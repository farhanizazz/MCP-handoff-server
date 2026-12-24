import { describe, expect, it } from "vitest";
import {
  isAllowedGitHubUser,
  parseCookies,
  timingSafeEqual,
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

describe("isAllowedGitHubUser", () => {
  it("defaults to GITHUB_OWNER when ALLOWED_GITHUB_USERS is unset or empty", () => {
    expect(
      isAllowedGitHubUser("FarhanIzazz", {
        GITHUB_OWNER: "farhanizazz",
        ALLOWED_GITHUB_USERS: "",
      }),
    ).toBe(true);
    expect(
      isAllowedGitHubUser("someone-else", {
        GITHUB_OWNER: "farhanizazz",
        ALLOWED_GITHUB_USERS: undefined,
      }),
    ).toBe(false);
  });

  it("supports comma-separated case-insensitive allowlists", () => {
    const env = {
      GITHUB_OWNER: "org-owner",
      ALLOWED_GITHUB_USERS: "Alice, bob , Charlie",
    };
    expect(isAllowedGitHubUser("alice", env)).toBe(true);
    expect(isAllowedGitHubUser("BOB", env)).toBe(true);
    expect(isAllowedGitHubUser("org-owner", env)).toBe(false);
    expect(isAllowedGitHubUser("eve", env)).toBe(false);
  });

  it("supports wildcard '*' to allow any GitHub user", () => {
    expect(
      isAllowedGitHubUser("anyone", {
        GITHUB_OWNER: "owner",
        ALLOWED_GITHUB_USERS: "*",
      }),
    ).toBe(true);
    expect(
      isAllowedGitHubUser("anyone", {
        GITHUB_OWNER: "owner",
        ALLOWED_GITHUB_USERS: "alice, *",
      }),
    ).toBe(true);
  });

  it("denies all when both allowlist and owner are empty or login is blank", () => {
    expect(
      isAllowedGitHubUser("alice", {
        GITHUB_OWNER: "",
        ALLOWED_GITHUB_USERS: "",
      }),
    ).toBe(false);
    expect(
      isAllowedGitHubUser("  ", {
        GITHUB_OWNER: "owner",
        ALLOWED_GITHUB_USERS: "*",
      }),
    ).toBe(false);
  });
});

describe("parseCookies", () => {
  it("parses multiple cookies and decodes values", () => {
    expect(parseCookies(null)).toEqual({});
    expect(parseCookies("__handoff_csrf=abc%20123; other=foo=bar")).toEqual({
      __handoff_csrf: "abc 123",
      other: "foo=bar",
    });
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
