import "server-only";
import { mkdir, writeFile, readFile, unlink } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { scanBuffer } from "./virus-scan";

/**
 * Storage adapter. Today it writes to a local folder (STORAGE_DIR).
 * When cloud storage is ready, add an S3 driver here and set STORAGE_DRIVER=s3.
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
  const path = safePath(key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, buffer);
  return key;
}

export async function readObject(key: string): Promise<{ body: Buffer; contentType: string }> {
  const body = await readFile(safePath(key));
  const ext = key.split(".").pop() || "";
  const type =
    Object.entries(MIME_EXT).find(([, e]) => e === ext)?.[0] ?? "application/octet-stream";
  return { body, contentType: type };
}

export async function deleteObject(key: string): Promise<void> {
  try {
    await unlink(safePath(key));
  } catch {
    /* already gone */
  }
}

/** Only keys inside ROOT can be read or written. Blocks path traversal. */
function safePath(key: string): string {
  const clean = key.replace(/\\/g, "/");
  const segments = clean.split("/");
  if (
    !clean ||
    clean.startsWith("/") ||
    segments.some((part) => part === "" || part === "." || part === "..")
  ) {
    throw new UploadError("Invalid file key.");
  }
  const path = resolve(ROOT, clean);
  if (!path.startsWith(ROOT + sep)) throw new UploadError("Invalid file key.");
  return path;
}

/** File-size hint for the user, so a message names the limit of that bucket. */
export function bucketLimitText(bucket: Bucket): string {
  const mb = Math.round(MAX_BYTES[bucket] / (1024 * 1024));
  return `${mb} MB`;
}

/** Public URL for a key. Private student IDs go through a guarded route. */
export function publicUrl(key: string): string {
  return `/api/files/${key.split("/").map(encodeURIComponent).join("/")}`;
}
