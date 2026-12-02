import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import crypto from "node:crypto";

export const runtime = "nodejs";

const ENCRYPTION_KEY =
  process.env.ENCRYPTION_KEY || "12345678901234567890123456789012";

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
    const iv = Buffer.from(textParts.shift()!, "hex");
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

export async function GET(req: NextRequest) {
  const email = (req.nextUrl.searchParams.get("email") || "")
    .trim()
    .toLowerCase();
  const otpId = (req.nextUrl.searchParams.get("otpId") || "").trim();
  const exp = (req.nextUrl.searchParams.get("exp") || "").trim();
  const token = (req.nextUrl.searchParams.get("token") || "").trim();

  const publicOrigin = getBaseUrl();

  if (!email || !otpId || !exp || !token) {
    return NextResponse.redirect(`${publicOrigin}/auth/login`);
  }

  const otpRecord = await prisma.otp.findUnique({
    where: { id: otpId },
  });

  if (
    !otpRecord ||
    otpRecord.type !== "LOGIN" ||
    decrypt(otpRecord.email).trim().toLowerCase() !== email
  ) {
    return NextResponse.redirect(`${publicOrigin}/auth/login`);
  }

  const expectedToken = crypto
    .createHmac("sha256", ENCRYPTION_KEY)
    .update(`${otpRecord.id}:${otpRecord.code}:${exp}`)
    .digest("hex");

  const tokenBuf = Buffer.from(token, "hex");
  const expectedBuf = Buffer.from(expectedToken, "hex");

  if (
    tokenBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(tokenBuf, expectedBuf)
  ) {
    return NextResponse.redirect(`${publicOrigin}/auth/login`);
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
        loginLockedUntil: new Date(Date.now() + 15 * 60 * 1000),
      },
    });
  }

  // 3. Arahkan pengguna asli ke halaman lupa/reset password
  return NextResponse.redirect(
    `${publicOrigin}/auth/forgot-password?email=${encodeURIComponent(email)}&reason=unauthorized`,
  );
}
