import "server-only";
import { mkdir, writeFile, readFile, unlink } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { scanBuffer } from "./virus-scan";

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
  // A virus check runs before the file is saved. When CLAMAV_HOST is set, an
  // upload that cannot be checked is refused, not accepted.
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
  const key = `${bucket}/${ownerId}/${randomUUID()}.${ext}`;

  if (storageDriver() === "s3") {
    const { PutObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await s3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: envValue("R2_BUCKET"),
        Key: key,
        Body: buffer,
        ContentType: file.type,
        CacheControl:
          bucket === "student-ids"
            ? "private, no-store"
            : "public, max-age=31536000, immutable",
      }),
    );
    return key;
  }

  const path = safePath(key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, buffer);
  return key;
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
