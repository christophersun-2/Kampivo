import "server-only";

/**
 * Optional image check before a photo is saved.
 *
 * The app posts the photo to the service in IMAGE_MODERATION_URL. The
 * service answers { "flagged": true|false, "reason": "..." }. Any service
 * that speaks this small contract works.
 *
 * When the setting is empty the check is skipped, so the site still works.
 * When the setting is present and the service cannot answer, the upload is
 * refused: an unchecked photo is not accepted while the check is on.
 */

export type ModerationAnswer = { checked: boolean; flagged: boolean; reason?: string };

function settings(): { url: string; key: string } {
  return {
    url: (process.env.IMAGE_MODERATION_URL || "").trim(),
    key: (process.env.IMAGE_MODERATION_API_KEY || "").trim(),
  };
}

export function imageModerationConfigured(): boolean {
  return Boolean(settings().url);
}

export async function moderateImage(buffer: Buffer, mimeType: string): Promise<ModerationAnswer> {
  const { url, key } = settings();
  if (!url) return { checked: false, flagged: false };

  // The photo travels to another service, so the address must be encrypted.
  if (!/^https:\/\//i.test(url)) {
    console.error("[image-check] IMAGE_MODERATION_URL must start with https. The check is refused.");
    throw new Error("image check address is not https");
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({ image: buffer.toString("base64"), mimeType }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 200);
      console.error(`[image-check] the service returned ${response.status}: ${detail}`);
      throw new Error("image check failed");
    }

    const body = (await response.json()) as { flagged?: unknown; reason?: unknown };
    const flagged = body.flagged === true;
    const reason = typeof body.reason === "string" ? body.reason.slice(0, 200) : undefined;
    return { checked: true, flagged, reason };
  } catch (error) {
    console.error("[image-check] the photo could not be checked", error);
    throw error;
  }
}
