import "server-only";
import { mkdir, writeFile, readFile, unlink, copyFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { scanBuffer } from "./virus-scan";
import { moderateImage } from "./image-moderation";
import { db } from "@/src/lib/db";
import { scanJobs } from "@/src/db/schema";

/**
 * Storage adapter. Two drivers, one set of functions:
 *   local -> a folder on the app server (STORAGE_DIR). Use it in development.
 *   s3    -> Cloudflare R2 or any S3-compatible bucket. Set STORAGE_DRIVER=s3.
 * Nothing else in the app needs to change.
 */
const ROOT = join(process.cwd(), process.env.STORAGE_DIR || ".storage");

export type Bucket = "listings" | "student-ids" | "avatars";

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

const SIGNATURES: Record<string, number[][]> = {
  "image/jpeg": [[0xff, 0xd8, 0xff]],
  "image/png": [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  "image/webp": [[0x52, 0x49, 0x46, 0x46]],
  "application/pdf": [[0x25, 0x50, 0x44, 0x46]],
};

function matchesSignature(buffer: Buffer, mimeType: string): boolean {
  const candidates = SIGNATURES[mimeType] ?? [];
  return candidates.some((signature) =>
    signature.every((byte, index) => buffer[index] === byte),
  );
}

const BUCKET_MIME: Record<Bucket, string[]> = {
  listings: ["image/jpeg", "image/png", "image/webp"],
  avatars: ["image/jpeg", "image/png", "image/webp"],
  "student-ids": ["image/jpeg", "image/png", "image/webp", "application/pdf"],
};

const MAX_BYTES: Record<Bucket, number> = {
  listings: 6 * 1024 * 1024,
  avatars: 2 * 1024 * 1024,
  "student-ids": 6 * 1024 * 1024,
};

export class UploadError extends Error {}

/** "local" unless STORAGE_DRIVER is set to "s3". */
export function storageDriver(): "local" | "s3" {
  return (process.env.STORAGE_DRIVER || "local").trim().toLowerCase() === "s3"
    ? "s3"
    : "local";
}

/**
 * When true, an upload goes to the quarantine prefix and a scan job row is
 * written. The worker scans it and then copies it to the final key.
 * Default "sync" keeps the old behaviour: scan before the upload finishes.
 */
export function asyncScanEnabled(): boolean {
  return (process.env.UPLOAD_SCAN_MODE || "sync").trim().toLowerCase() === "async";
}

type S3ClientType = import("@aws-sdk/client-s3").S3Client;
let cachedClient: S3ClientType | null = null;

function envValue(name: string): string {
  return (process.env[name] || "").trim();
}

/** Names of the settings that are still empty. Used by errors and health. */
export function missingStorageSettings(): string[] {
  const missing: string[] = [];
  if (!envValue("R2_ACCESS_KEY_ID")) missing.push("R2_ACCESS_KEY_ID");
  if (!envValue("R2_SECRET_ACCESS_KEY")) missing.push("R2_SECRET_ACCESS_KEY");
  if (!envValue("R2_BUCKET")) missing.push("R2_BUCKET");
  if (!envValue("R2_ACCOUNT_ID") && !envValue("R2_ENDPOINT")) {
    missing.push("R2_ACCOUNT_ID");
  }
  return missing;
}

/** One client per process, built only when a bucket call is made. */
async function s3Client(): Promise<S3ClientType> {
  if (cachedClient) return cachedClient;
  const missing = missingStorageSettings();
  if (missing.length > 0) {
    throw new UploadError(`Cloud storage is not set up: ${missing.join(", ")} is empty.`);
  }
  const account = envValue("R2_ACCOUNT_ID");
  const endpoint = envValue("R2_ENDPOINT") || `https://${account}.r2.cloudflarestorage.com`;
  const { S3Client } = await import("@aws-sdk/client-s3");
  cachedClient = new S3Client({
    region: "auto",
    endpoint,
    credentials: {
      accessKeyId: envValue("R2_ACCESS_KEY_ID"),
      secretAccessKey: envValue("R2_SECRET_ACCESS_KEY"),
    },
  });
  return cachedClient;
}

/** Write bytes to a key. The key must already be validated by the caller. */
async function writeBuffer(key: string, buffer: Buffer, contentType: string): Promise<void> {
  const clean = assertKey(key);
  if (storageDriver() === "s3") {
    const { PutObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await s3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: envValue("R2_BUCKET"),
        Key: clean,
        Body: buffer,
        ContentType: contentType,
        CacheControl: clean.startsWith("student-ids/") || clean.startsWith("quarantine/")
          ? "private, no-store"
          : "public, max-age=31536000, immutable",
      }),
    );
    return;
  }
  const path = safePath(clean);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, buffer);
}

export async function putObject(bucket: Bucket, file: File, ownerId: string): Promise<string> {
  if (!BUCKET_MIME[bucket].includes(file.type)) {
    throw new UploadError("Use a JPG, PNG, WebP or PDF file.");
  }
  if (file.size > MAX_BYTES[bucket]) {
    throw new UploadError("File is too large. The limit is 6 MB.");
  }
  const ext = MIME_EXT[file.type];
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length === 0 || !matchesSignature(buffer, file.type)) {
    throw new UploadError("The file does not match its type. Upload a real JPG, PNG, WebP or PDF.");
  }

  // Synchronous check by default. With UPLOAD_SCAN_MODE=async a public file
  // goes to quarantine and the worker scans it, so the upload never waits.
  // Student IDs stay synchronous on purpose: a public bucket must never hold
  // an unchecked private document in its quarantine prefix.
  if (!asyncScanEnabled() || bucket === "student-ids") {
    try {
      const scan = await scanBuffer(buffer);
      if (scan === "infected") {
        throw new UploadError("This file failed the virus check. Upload a different file.");
      }
    } catch (error) {
      if (error instanceof UploadError) throw error;
      console.error("[upload] virus scan failed", error);
      throw new UploadError("The virus check is not available right now. Try again in a minute.");
    }
  }

  // Photo check. It runs only when IMAGE_MODERATION_URL is set. A photo the
  // service marks as unsafe is refused, and a check that cannot answer also
  // refuses, so an unchecked photo is never saved while the check is on.
  if (bucket !== "student-ids" && file.type.startsWith("image/")) {
    try {
      const verdict = await moderateImage(buffer, file.type);
      if (verdict.flagged) {
        throw new UploadError(
          verdict.reason
            ? `This photo was blocked: ${verdict.reason}`
            : "This photo was blocked by the image check. Use a different photo.",
        );
      }
    } catch (error) {
      if (error instanceof UploadError) throw error;
      throw new UploadError("The photo check is not available right now. Try again in a minute.");
    }
  }

  const key = `${bucket}/${ownerId}/${randomUUID()}.${ext}`;

  if (asyncScanEnabled() && bucket !== "student-ids") {
    const quarantineKey = `quarantine/${key}`;
    try {
      await writeBuffer(quarantineKey, buffer, file.type);
      await db.insert(scanJobs).values({
        id: randomUUID(),
        bucket,
        ownerId,
        finalKey: key,
        quarantineKey,
        mimeType: file.type,
        status: "PENDING",
      });
    } catch (error) {
      await deleteObject(quarantineKey);
      console.error("[upload] could not queue the virus scan", error);
      throw new UploadError("The file could not be saved for checking. Try again.");
    }
    return key;
  }

  await writeBuffer(key, buffer, file.type);
  return key;
}

/**
 * Copy one object to another key. Used by the scan worker to move a clean
 * file from quarantine to its public key.
 */
export async function copyObject(fromKey: string, toKey: string, contentType?: string): Promise<void> {
  const from = assertKey(fromKey);
  const to = assertKey(toKey);
  const type = contentType || contentTypeFromKey(to);
  if (storageDriver() === "s3") {
    const { CopyObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await s3Client();
    const source = `/${envValue("R2_BUCKET")}/${from.split("/").map(encodeURIComponent).join("/")}`;
    await client.send(
      new CopyObjectCommand({
        Bucket: envValue("R2_BUCKET"),
        Key: to,
        CopySource: source,
        ContentType: type,
        CacheControl: to.startsWith("student-ids/")
          ? "private, no-store"
          : "public, max-age=31536000, immutable",
        MetadataDirective: "REPLACE",
      }),
    );
    return;
  }
  const target = safePath(to);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(safePath(from), target);
}

export async function readObject(key: string): Promise<{ body: Buffer; contentType: string }> {
  if (storageDriver() === "s3") {
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await s3Client();
    const result = await client.send(
      new GetObjectCommand({ Bucket: envValue("R2_BUCKET"), Key: assertKey(key) }),
    );
    const bytes = await result.Body?.transformToByteArray();
    if (!bytes) throw new UploadError("The file is empty or missing.");
    return {
      body: Buffer.from(bytes),
      contentType: result.ContentType || contentTypeFromKey(key),
    };
  }
  const body = await readFile(safePath(key));
  return { body, contentType: contentTypeFromKey(key) };
}

export async function deleteObject(key: string): Promise<void> {
  if (storageDriver() === "s3") {
    try {
      const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
      const client = await s3Client();
      await client.send(
        new DeleteObjectCommand({ Bucket: envValue("R2_BUCKET"), Key: assertKey(key) }),
      );
    } catch (error) {
      console.error("[storage] delete failed", error);
    }
    return;
  }
  try {
    await unlink(safePath(key));
  } catch {
    /* already gone */
  }
}

function contentTypeFromKey(key: string): string {
  const ext = key.split(".").pop() || "";
  return (
    Object.entries(MIME_EXT).find(([, e]) => e === ext)?.[0] ?? "application/octet-stream"
  );
}

/** A key must never leave the bucket root. Blocks empty and ".." parts. */
function assertKey(key: string): string {
  const clean = key.replace(/\\/g, "/");
  const segments = clean.split("/");
  if (
    !clean ||
    clean.startsWith("/") ||
    segments.some((part) => part === "" || part === "." || part === "..")
  ) {
    throw new UploadError("Invalid file key.");
  }
  return clean;
}

/** Only keys inside ROOT can be read or written. Blocks path traversal. */
function safePath(key: string): string {
  const clean = assertKey(key);
  const path = resolve(ROOT, clean);
  if (!path.startsWith(ROOT + sep)) throw new UploadError("Invalid file key.");
  return path;
}

/** File-size hint for the user, so a message names the limit of that bucket. */
export function bucketLimitText(bucket: Bucket): string {
  const mb = Math.round(MAX_BYTES[bucket] / (1024 * 1024));
  return `${mb} MB`;
}

/**
 * Public URL for a key. Photos and avatars go straight from the bucket when a
 * public bucket URL is set, so the app server does not stream them.
 * Student IDs always go through the guarded route.
 */
export function publicUrl(key: string): string {
  const route = `/api/files/${key.split("/").map(encodeURIComponent).join("/")}`;
  const bucket = key.split("/")[0];
  if (bucket === "student-ids" || storageDriver() !== "s3") return route;
  const base = envValue("R2_PUBLIC_URL").replace(/\/+$/, "");
  if (!base) return route;
  return `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;
}
