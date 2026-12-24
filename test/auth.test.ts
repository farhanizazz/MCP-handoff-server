import { describe, expect, it } from "vitest";
import {
  timingSafeEqual,
  verifyBearerToken,
  verifyGitHubSignature,
} from "../src/auth.js";

async function sign(secret: string, body: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  const hex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `sha256=${hex}`;
}

describe("timingSafeEqual", () => {
  it("matches identical byte arrays and rejects different ones", () => {
    const enc = new TextEncoder();
    expect(timingSafeEqual(enc.encode("abc"), enc.encode("abc"))).toBe(true);
    expect(timingSafeEqual(enc.encode("abc"), enc.encode("abd"))).toBe(false);
    expect(timingSafeEqual(enc.encode("abc"), enc.encode("abcd"))).toBe(false);
  });
});

describe("verifyBearerToken", () => {
  it("allows requests when expected token is unset or empty", () => {
    const req = new Request("https://example.com/mcp");
    expect(verifyBearerToken(req, undefined)).toBe(true);
    expect(verifyBearerToken(req, "")).toBe(true);
    expect(verifyBearerToken(req, "   ")).toBe(true);
  });

  it("accepts matching Bearer token and rejects missing/wrong tokens", () => {
    const ok = new Request("https://example.com/mcp", {
      headers: { Authorization: "Bearer super-secret" },
    });
    const wrong = new Request("https://example.com/mcp", {
      headers: { Authorization: "Bearer wrong-secret" },
    });
    const wrongScheme = new Request("https://example.com/mcp", {
      headers: { Authorization: "Basic super-secret" },
    });
    const missing = new Request("https://example.com/mcp");

    expect(verifyBearerToken(ok, "super-secret")).toBe(true);
    expect(verifyBearerToken(wrong, "super-secret")).toBe(false);
    expect(verifyBearerToken(wrongScheme, "super-secret")).toBe(false);
    expect(verifyBearerToken(missing, "super-secret")).toBe(false);
  });
});

describe("verifyGitHubSignature", () => {
  it("allows requests when secret is unset", async () => {
    expect(await verifyGitHubSignature("{}", null, undefined)).toBe(true);
    expect(await verifyGitHubSignature("{}", null, "")).toBe(true);
  });

  it("validates authentic HMAC-SHA256 signature and rejects invalid/missing ones", async () => {
    const secret = "webhook-secret-123";
    const body = JSON.stringify({ ref: "refs/heads/main" });
    const validSig = await sign(secret, body);

    expect(await verifyGitHubSignature(body, validSig, secret)).toBe(true);
    expect(await verifyGitHubSignature(body, "sha256=deadbeef", secret)).toBe(
      false,
    );
    expect(await verifyGitHubSignature(body, "md5=1234", secret)).toBe(false);
    expect(await verifyGitHubSignature(body, null, secret)).toBe(false);
    expect(
      await verifyGitHubSignature(`${body} `, validSig, secret),
    ).toBe(false);
  });
});
