/**
 * Check the Cloudflare R2 settings in .env before you switch the app over.
 * It writes one small file, reads it back, then deletes it.
 *
 * Run: npm run storage:check
 * Exit 0 means the keys, the bucket name and the endpoint all work.
 */
import "../src/db/load-env";
import {
  HeadBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

function env(name: string): string {
  return (process.env[name] || "").trim();
}

const account = env("R2_ACCOUNT_ID");
const endpoint = env("R2_ENDPOINT") || (account ? `https://${account}.r2.cloudflarestorage.com` : "");
const bucket = env("R2_BUCKET");
const accessKeyId = env("R2_ACCESS_KEY_ID");
const secretAccessKey = env("R2_SECRET_ACCESS_KEY");
const publicBase = env("R2_PUBLIC_URL").replace(/\/+$/, "");

const settings: Array<[string, string]> = [
  ["R2_ACCOUNT_ID", account],
  ["R2_ENDPOINT (or account id)", endpoint],
  ["R2_BUCKET", bucket],
  ["R2_ACCESS_KEY_ID", accessKeyId],
  ["R2_SECRET_ACCESS_KEY", secretAccessKey],
  ["R2_PUBLIC_URL (optional)", publicBase],
];

console.log("Settings found in .env (values are not printed):");
for (const [name, value] of settings) {
  console.log(`  ${value ? "set    " : "MISSING"} ${name}`);
}

const missing = settings
  .filter(([name, value]) => !value && !name.startsWith("R2_PUBLIC_URL"))
  .map(([name]) => name);
if (missing.length > 0) {
  console.error(`\nAdd these to .env first: ${missing.join(", ")}`);
  process.exit(1);
}

const client = new S3Client({
  region: "auto",
  endpoint,
  credentials: { accessKeyId, secretAccessKey },
});

const key = `health/check-${Date.now()}.txt`;
const body = Buffer.from(`kampivo r2 check ${new Date().toISOString()}`);

async function main() {
  console.log("\n1. HeadBucket: is the bucket name correct and reachable?");
  await client.send(new HeadBucketCommand({ Bucket: bucket }));
  console.log("   ok");

  console.log("2. PutObject: can the app write a file?");
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: "text/plain",
      CacheControl: "private, no-store",
    }),
  );
  console.log(`   ok, wrote ${key}`);

  if (publicBase) {
    console.log("3. Public URL: can a browser read the bucket without a key?");
    const url = `${publicBase}/${key}`;
    const response = await fetch(url);
    console.log(`   ${response.status} ${response.ok ? "ok" : "not public yet"} (${url})`);
  } else {
    console.log("3. Public URL: R2_PUBLIC_URL is not set, photos stay on /api/files.");
  }

  console.log("4. GetObject: can the app read a file?");
  const found = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const bytes = await found.Body?.transformToByteArray();
  const same = bytes ? Buffer.from(bytes).equals(body) : false;
  console.log(`   ${same ? "ok, same bytes" : "FAILED, bytes differ"}`);

  console.log("5. DeleteObject: can the app remove a file?");
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  console.log("   ok");

  if (!same) process.exit(1);
  console.log("\nR2 is ready. Set STORAGE_DRIVER=s3 and restart the app.");
}

main().catch(async (error) => {
  console.error("\nR2 check failed:", error?.message || error);
  // Try to remove the test file even when a later step failed.
  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch {
    /* nothing to clean */
  }
  process.exit(1);
});
