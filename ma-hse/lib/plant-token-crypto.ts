import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

// The server keeps a sealed copy of each QR token so any admin of the plant can show and share it again.
// The key follows TOKEN_PEPPER on purpose: TOKEN_PEPPER can never change while QR codes exist (that would
// invalidate them all), whereas NEXTAUTH_SECRET is rotated to end every session.
function sealingKey() {
  return createHash("sha256").update(`maxsafety-plant-access-token:${env.TOKEN_PEPPER}`).digest();
}

export function sealPlantToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealingKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

/** Null when the copy cannot be read (another key, a damaged value): the QR then shows as not recovered. */
export function openPlantToken(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, "base64");
    if (raw.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", sealingKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
