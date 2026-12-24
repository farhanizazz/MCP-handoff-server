const textEncoder = new TextEncoder();

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const byteA = i < a.length ? a[i] : 0;
    const byteB = i < b.length ? b[i] : 0;
    diff |= byteA ^ byteB;
  }
  return diff === 0;
}

export function verifyBearerToken(
  request: Request,
  expectedToken?: string,
): boolean {
  if (!expectedToken || expectedToken.trim() === "") {
    return true;
  }

  const authHeader = request.headers.get("Authorization");
  if (!authHeader) {
    return false;
  }

  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) {
    return false;
  }

  const provided = textEncoder.encode(match[1]);
  const expected = textEncoder.encode(expectedToken);
  return timingSafeEqual(provided, expected);
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export async function verifyGitHubSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret?: string,
): Promise<boolean> {
  if (!secret || secret.trim() === "") {
    return true;
  }

  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signatureBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    textEncoder.encode(rawBody),
  );

  const expectedHeader = `sha256=${bytesToHex(new Uint8Array(signatureBuffer))}`;
  return timingSafeEqual(
    textEncoder.encode(signatureHeader.trim()),
    textEncoder.encode(expectedHeader),
  );
}
