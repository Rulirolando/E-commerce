import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import crypto from "node:crypto";

export const runtime = "nodejs";

const ENCRYPTION_KEY =
  process.env.ENCRYPTION_KEY || "12345678901234567890123456789012";

const LOCK_15_MINUTES_MS = 15 * 60 * 1000;

function getBaseUrl() {
  return (
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
}

function decrypt(text: string) {
  try {
    const textParts = text.split(":");
    const ivHex = textParts.shift();
    if (!ivHex || textParts.length === 0) return text;
    const iv = Buffer.from(ivHex, "hex");
    const encryptedText = Buffer.from(textParts.join(":"), "hex");
    const decipher = crypto.createDecipheriv(
      "aes-256-cbc",
      Buffer.from(ENCRYPTION_KEY),
      iv,
    );
    let decrypted = decipher.update(encryptedText);
    decrypted = Buffer.concat([decrypted, decipher.final()]);
    return decrypted.toString();
  } catch {
    return text;
  }
}

function isValidHex64(value: string) {
  return /^[a-f0-9]{64}$/i.test(value);
}

export async function GET(req: NextRequest) {
  const publicOrigin = getBaseUrl();
  const fallbackLoginUrl = `${publicOrigin}/auth/login`;

  try {
    const email = (req.nextUrl.searchParams.get("email") || "")
      .trim()
      .toLowerCase();
    const otpId = (req.nextUrl.searchParams.get("otpId") || "").trim();
    const exp = (req.nextUrl.searchParams.get("exp") || "").trim();
    const token = (req.nextUrl.searchParams.get("token") || "")
      .trim()
      .toLowerCase();

    if (!email || !otpId || !exp || !isValidHex64(token)) {
      return NextResponse.redirect(fallbackLoginUrl);
    }

    const expMs = Number(exp);
    if (!Number.isFinite(expMs) || expMs <= 0) {
      return NextResponse.redirect(fallbackLoginUrl);
    }

    const otpRecord = await prisma.otp.findUnique({
      where: { id: otpId },
    });

    if (
      !otpRecord ||
      otpRecord.type !== "LOGIN" ||
      decrypt(otpRecord.email).trim().toLowerCase() !== email
    ) {
      return NextResponse.redirect(fallbackLoginUrl);
    }

    // Pastikan exp pada query cocok dengan waktu kedaluwarsa record OTP
    if (otpRecord.expiresAt.getTime() !== expMs) {
      return NextResponse.redirect(fallbackLoginUrl);
    }

    const expectedToken = crypto
      .createHmac("sha256", ENCRYPTION_KEY)
      .update(`${otpRecord.id}:${otpRecord.code}:${exp}`)
      .digest("hex")
      .toLowerCase();

    const tokenBuf = Buffer.from(token, "hex");
    const expectedBuf = Buffer.from(expectedToken, "hex");

    if (
      tokenBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(tokenBuf, expectedBuf)
    ) {
      return NextResponse.redirect(fallbackLoginUrl);
    }

    // 1. Blokir OTP login yang sedang aktif
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: {
        blocked: true,
        expiresAt: new Date(0),
      },
    });

    // 2. Kunci akun sementara (15 menit) karena password sudah diketahui pihak lain
    const users = await prisma.user.findMany({
      select: { id: true, email: true },
    });
    const user = users.find(
      (u) => decrypt(u.email).trim().toLowerCase() === email,
    );

    if (user) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 3,
          loginLockedUntil: new Date(Date.now() + LOCK_15_MINUTES_MS),
        },
      });
    }

    // 3. Arahkan pengguna asli ke halaman lupa/reset password
    return NextResponse.redirect(
      `${publicOrigin}/auth/forgot-password?email=${encodeURIComponent(email)}&reason=unauthorized`,
    );
  } catch (error) {
    console.error("Report unauthorized login error:", error);
    return NextResponse.redirect(fallbackLoginUrl);
  }
}
