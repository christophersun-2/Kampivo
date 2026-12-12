import { readObject } from "@/src/lib/storage";
import { canViewVerificationDocs, getCurrentUser } from "@/src/lib/auth";

/**
 * Serves uploaded files.
 * Listing photos and avatars are public. Student IDs are private: only the
 * owner or an admin role that reviews Student IDs can open them.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ key: string[] }> },
) {
  const { key } = await params;
  const path = key.join("/");
  const bucket = key[0];
  const isStudentId = bucket === "student-ids";
  const isPublic = bucket === "listings" || bucket === "avatars";

  if (!isPublic) {
    const user = await getCurrentUser();
    if (!user) return new Response("Unauthorized", { status: 401 });
    if (isStudentId && !canViewVerificationDocs(user) && user.id !== key[1]) {
      return new Response("Forbidden", { status: 403 });
    }
    if (!isStudentId) return new Response("Forbidden", { status: 403 });
  }

  try {
    const { body, contentType } = await readObject(path);
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": "inline",
        "Cache-Control": isStudentId ? "private, no-store" : "public, max-age=31536000, immutable",
        "Content-Security-Policy": "default-src 'none'; object-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
