import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hasValidGithubWebhookSignature } from "../../src/lib/github-webhook-security.js";

const secret = "test-webhook-secret";
const raw = Buffer.from('{"action":"opened","repository":{"full_name":"owner/repo"}}');
const signature = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;

describe("hasValidGithubWebhookSignature", () => {
  it("accepts an HMAC generated from the exact request bytes", () => {
    expect(hasValidGithubWebhookSignature(raw, signature, secret)).toBe(true);
  });

  it("rejects a modified body, malformed header, and mismatched secret", () => {
    expect(hasValidGithubWebhookSignature(Buffer.from("{}"), signature, secret)).toBe(false);
    expect(hasValidGithubWebhookSignature(raw, "sha1=deadbeef", secret)).toBe(false);
    expect(hasValidGithubWebhookSignature(raw, signature, "another-secret")).toBe(false);
  });
});
