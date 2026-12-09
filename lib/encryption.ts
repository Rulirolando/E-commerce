import crypto from "node:crypto";

const LEGACY_KEY = "12345678901234567890123456789012";

function getKey(value: string): Buffer {
  const key = Buffer.from(value, "utf8");

  if (key.length !== 32) {
    throw new Error("Encryption key harus tepat 32 byte");
  }

  return key;
}

const currentKey = process.env.ENCRYPTION_KEY
  ? getKey(process.env.ENCRYPTION_KEY)
  : null;

function decryptWithKey(text: string, key: Buffer): string {
  const [ivHex, encryptedHex] = text.split(":");

  if (!ivHex || !encryptedHex || ivHex.length !== 32) {
    throw new Error("Format ciphertext tidak valid");
  }

  const decipher = crypto.createDecipheriv(
    "aes-256-cbc",
    key,
    Buffer.from(ivHex, "hex"),
  );

  return Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
}

export function encrypt(text: string): string {
  if (!currentKey) {
    throw new Error("ENCRYPTION_KEY belum dikonfigurasi");
  }

  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-cbc", currentKey, iv);

  const encrypted = Buffer.concat([
    cipher.update(text, "utf8"),
    cipher.final(),
  ]);

  return `${iv.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decrypt(text: string): string {
  if (!text || !text.includes(":")) return text;

  try {
    if (currentKey) return decryptWithKey(text, currentKey);
  } catch {}

  try {
    return decryptWithKey(text, getKey(LEGACY_KEY));
  } catch {
    return text;
  }
}
