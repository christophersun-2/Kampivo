"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/lib/db";
import { notifications, studentVerifications, users } from "@/src/db/schema";
import { requireUser } from "@/src/lib/auth";
import { putObject, UploadError } from "@/src/lib/storage";
import { newId } from "@/src/lib/crypto";
import { BLOCKED_MESSAGE, isDetailBlocked, normalizeStudentId } from "@/src/lib/deletion";
import { verificationIsCurrent } from "@/src/lib/verification";

export type VerificationState = { error?: string; ok?: string };

const schema = z.object({
  institution: z.string().trim().min(3, "Enter your institution.").max(120),
  studentIdNumber: z.string().trim().min(4, "Enter your student ID number.").max(40),
});

export async function submitVerificationAction(
  _prev: VerificationState,
  formData: FormData,
): Promise<VerificationState> {
  const user = await requireUser();

  if (verificationIsCurrent(user.studentVerifiedAt, user.studentVerificationExpiresAt)) {
    return { ok: "Your Student ID is already verified." };
  }

  const pending = await db
    .select({ id: studentVerifications.id })
    .from(studentVerifications)
    .where(and(eq(studentVerifications.userId, user.id), eq(studentVerifications.status, "PENDING")))
    .limit(1);

  if (pending.length) {
    return { ok: "Your Student ID is already waiting for review." };
  }

  const parsed = schema.safeParse({
    institution: formData.get("institution"),
    studentIdNumber: formData.get("studentIdNumber"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  }

  const blockedNow = await isDetailBlocked([
    { kind: "STUDENT_ID", value: normalizeStudentId(parsed.data.studentIdNumber) },
  ]);
  if (blockedNow) {
    return { error: BLOCKED_MESSAGE };
  }

  const file = formData.get("document");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Attach a photo or PDF of your Student ID." };
  }

  let key: string;
  try {
    key = await putObject("student-ids", file, user.id);
  } catch (err) {
    return { error: err instanceof UploadError ? err.message : "The upload failed. Try again." };
  }

  await db.insert(studentVerifications).values({
    id: newId(),
    userId: user.id,
    campusId: user.campusId,
    institution: parsed.data.institution,
    studentIdNumber: parsed.data.studentIdNumber,
    documentKey: key,
    documentMime: file.type,
    status: "PENDING",
  });

  await db
    .update(users)
    .set({ studentIdNumber: parsed.data.studentIdNumber, updatedAt: new Date() })
    .where(eq(users.id, user.id));

  await db.insert(notifications).values({
    id: newId(),
    userId: user.id,
    type: "VERIFICATION",
    title: "Student ID received",
    body: "An admin will review your Student ID. You will get a message when it is approved.",
    link: "/dashboard#verification",
  });

  revalidatePath("/dashboard");
  return { ok: "Student ID sent for review. This usually takes one working day." };
}
