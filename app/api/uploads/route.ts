import { NextResponse } from "next/server";
import { getCurrentUser } from "@/src/lib/auth";
import { putObject, UploadError } from "@/src/lib/storage";
import { rateLimit } from "@/src/lib/rate-limit";

/**
 * One listing photo at a time, so the browser can show real progress.
 * The same checks as the listing form run here: signed in, allowed to sell,
 * Student ID verified, file type and size, virus scan inside putObject.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to upload photos." }, { status: 401 });
  }
  if (user.role === "ADMIN") {
    return NextResponse.json({ error: "Admin accounts cannot upload listing photos." }, { status: 403 });
  }
  if (user.role === "BUYER") {
    return NextResponse.json({ error: "Apply to sell before you upload photos." }, { status: 403 });
  }
  if (!user.studentVerifiedAt) {
    return NextResponse.json(
      { error: "Your Student ID is not verified yet. Send it from your dashboard first." },
      { status: 403 },
    );
  }

  const allowed = await rateLimit(`upload:${user.id}`, 40, 60 * 1000);
  if (!allowed.ok) {
    return NextResponse.json(
      { error: "Too many uploads. Wait a minute and try again." },
      { status: 429 },
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "The upload could not be read. Try again." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Choose a photo first." }, { status: 400 });
  }

  try {
    const key = await putObject("listings", file, user.id);
    return NextResponse.json({ key });
  } catch (error) {
    if (error instanceof UploadError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("[upload] failed", error);
    return NextResponse.json({ error: "The photo could not be uploaded. Try again." }, { status: 500 });
  }
}
