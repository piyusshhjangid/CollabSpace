import { createHmac, timingSafeEqual } from "node:crypto";

/** Verifies GitHub's sha256 signature using the raw request bytes. */
export function hasValidGithubWebhookSignature(raw: Buffer, signature: string | undefined, secret: string) {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;

  const expected = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  const providedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  return providedBuffer.length === expectedBuffer.length && timingSafeEqual(providedBuffer, expectedBuffer);
}
