import crypto from "node:crypto";

export const PENDING_AUTH_COOKIE = "rulshop_pending_auth";

export interface PendingAuthPayload {
  purpose: "login" | "register";
  email: string;
  userId?: string;
  exp: number;
}

function getDerivedKey(): Buffer {
  const secret =
    process.env.ENCRYPTION_KEY?.trim() ||
    process.env.AUTH_SECRET?.trim() ||
    process.env.NEXTAUTH_SECRET?.trim();

  if (!secret) {
    throw new Error("ENCRYPTION_KEY atau AUTH_SECRET belum dikonfigurasi");
  }

  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

export function sealPendingAuth(payload: PendingAuthPayload): string {
  const key = getDerivedKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const json = JSON.stringify(payload);
  const encrypted = Buffer.concat([
    cipher.update(json, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function unsealPendingAuth(
  token: string | null | undefined,
): PendingAuthPayload | null {
  if (!token || typeof token !== "string") return null;

  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [ivB64, tagB64, dataB64] = parts;
    const key = getDerivedKey();
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const data = Buffer.from(dataB64, "base64url");

    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([
      decipher.update(data),
      decipher.final(),
    ]).toString("utf8");

    const parsed = JSON.parse(decrypted) as Partial<PendingAuthPayload>;
    if (
      (parsed.purpose !== "login" && parsed.purpose !== "register") ||
      typeof parsed.email !== "string" ||
      !parsed.email ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }

    return {
      purpose: parsed.purpose,
      email: parsed.email.trim().toLowerCase(),
      userId: typeof parsed.userId === "string" ? parsed.userId : undefined,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function createLoginProof(email: string, userId: string): string {
  const key = getDerivedKey();
  const exp = Date.now() + 30 * 1000;
  const normalizedEmail = email.trim().toLowerCase();
  const sig = crypto
    .createHmac("sha256", key)
    .update(`login-proof:${normalizedEmail}:${userId}:${exp}`)
    .digest("hex");

  return `${exp}.${sig}`;
}

export function verifyLoginProof(
  email: string,
  userId: string,
  proof: string,
): boolean {
  if (!proof || typeof proof !== "string") return false;

  const parts = proof.split(".");
  if (parts.length !== 2) return false;

  const exp = Number(parts[0]);
  const providedSig = parts[1];
  if (!Number.isFinite(exp) || exp <= Date.now() || !providedSig) {
    return false;
  }

  try {
    const key = getDerivedKey();
    const normalizedEmail = email.trim().toLowerCase();
    const expectedSig = crypto
      .createHmac("sha256", key)
      .update(`login-proof:${normalizedEmail}:${userId}:${exp}`)
      .digest("hex");

    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function getPendingAuthCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
