import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
import crypto, { randomInt } from "node:crypto";

export const runtime = "nodejs";

const MAX_ATTEMPTS = 3;
const LOCK_DURATION = 2 * 60 * 1000;

const unknownEmailAttempts = new Map<
  string,
  { attempts: number; lockedUntil: number | null }
>();

function getBaseUrl() {
  return (
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
}

function getEncryptionKey(): Buffer {
  const value = process.env.ENCRYPTION_KEY;

  if (!value) {
    throw new Error("ENCRYPTION_KEY belum dikonfigurasi");
  }

  const key = Buffer.from(value, "utf8");

  if (key.length !== 32) {
    throw new Error("ENCRYPTION_KEY harus tepat 32 byte");
  }

  return key;
}

function decrypt(text: string) {
  try {
    const key = getEncryptionKey();
    const textParts = text.split(":");
    const iv = Buffer.from(textParts.shift()!, "hex");
    const encryptedText = Buffer.from(textParts.join(":"), "hex");

    const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);

    let decrypted = decipher.update(encryptedText);
    decrypted = Buffer.concat([decrypted, decipher.final()]);

    return decrypted.toString();
  } catch {
    return text;
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email dan password wajib diisi." },
        { status: 400 },
      );
    }

    // Jika kolom `email` di DB terenkripsi AES-256-CBC, `findUnique({ where: { email } })`
    // tidak akan menemukan baris yang terenkripsi. Gunakan pencocokan hasil decrypt
    // atau tambahkan kolom blind-index/hash jika ingin query langsung.
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        password: true,
        emailVerified: true,
        failedLoginAttempts: true,
        loginLockedUntil: true,
      },
    });

    const user = users.find(
      (u) => decrypt(u.email).trim().toLowerCase() === email,
    );

    if (!user || !user.password) {
      const current = unknownEmailAttempts.get(email) || {
        attempts: 0,
        lockedUntil: null,
      };

      if (current.lockedUntil && current.lockedUntil > Date.now()) {
        const remainingSeconds = Math.ceil(
          (current.lockedUntil - Date.now()) / 1000,
        );
        return NextResponse.json(
          {
            error: `Terlalu banyak percobaan login. Silakan tunggu ${remainingSeconds} detik.`,
            locked: true,
            remainingSeconds,
          },
          { status: 429 },
        );
      }

      if (current.lockedUntil && current.lockedUntil <= Date.now()) {
        current.attempts = 0;
        current.lockedUntil = null;
      }

      current.attempts += 1;

      if (current.attempts >= MAX_ATTEMPTS) {
        current.attempts = MAX_ATTEMPTS;
        current.lockedUntil = Date.now() + LOCK_DURATION;
        unknownEmailAttempts.set(email, current);

        return NextResponse.json(
          {
            error: "Email atau password salah 3 kali. Silakan tunggu 2 menit.",
            locked: true,
            remainingSeconds: 120,
          },
          { status: 429 },
        );
      }

      unknownEmailAttempts.set(email, current);
      const remainingAttempts = MAX_ATTEMPTS - current.attempts;

      return NextResponse.json(
        {
          error: `Email atau password salah. Sisa percobaan: ${remainingAttempts} kali.`,
          remainingAttempts,
        },
        { status: 401 },
      );
    }

    if (user.loginLockedUntil) {
      const remainingMs = user.loginLockedUntil.getTime() - Date.now();

      if (remainingMs > 0) {
        const remainingSeconds = Math.ceil(remainingMs / 1000);

        return NextResponse.json(
          {
            error: `Akun terkunci. Silakan tunggu ${remainingSeconds} detik.`,
            locked: true,
            remainingSeconds,
          },
          { status: 429 },
        );
      }

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          loginLockedUntil: null,
        },
      });
    }

    const validPassword = await bcrypt.compare(password, user.password);

    if (!validPassword) {
      const updatedUser = await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: {
            increment: 1,
          },
        },
        select: {
          failedLoginAttempts: true,
        },
      });

      if (updatedUser.failedLoginAttempts >= MAX_ATTEMPTS) {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: MAX_ATTEMPTS,
            loginLockedUntil: new Date(Date.now() + LOCK_DURATION),
          },
        });

        return NextResponse.json(
          {
            error:
              "Email atau password salah 3 kali. Akun dikunci selama 2 menit.",
            locked: true,
            remainingSeconds: 120,
          },
          { status: 429 },
        );
      }

      const remainingAttempts = MAX_ATTEMPTS - updatedUser.failedLoginAttempts;

      return NextResponse.json(
        {
          error: `Email atau password salah. Sisa percobaan: ${remainingAttempts} kali.`,
          remainingAttempts,
        },
        { status: 401 },
      );
    }

    unknownEmailAttempts.delete(email);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        loginLockedUntil: null,
      },
    });

    if (!user.emailVerified) {
      return NextResponse.json(
        { error: "Email kamu belum diverifikasi." },
        { status: 403 },
      );
    }

    const otp = randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + 2 * 60 * 1000);

    const existingOtpList = await prisma.otp.findMany({
      where: { type: "LOGIN" },
    });
    const existingOtp = existingOtpList.find(
      (item) => decrypt(item.email).trim().toLowerCase() === email,
    );

    const otpRecord = existingOtp
      ? await prisma.otp.update({
          where: { id: existingOtp.id },
          data: {
            code: otp,
            expiresAt,
            attempts: 0,
            blocked: false,
          },
        })
      : await prisma.otp.create({
          data: {
            email: user.email,
            code: otp,
            type: "LOGIN",
            expiresAt,
            attempts: 0,
            blocked: false,
          },
        });

    const encryptionKey = getEncryptionKey();
    const reportToken = crypto
      .createHmac("sha256", encryptionKey)
      .update(`${otpRecord.id}:${otp}:${expiresAt.getTime()}`)
      .digest("hex");

    const baseUrl = getBaseUrl();
    const reportUrl = `${baseUrl}/api/auth/report-unauthorized-login?email=${encodeURIComponent(
      email,
    )}&otpId=${encodeURIComponent(otpRecord.id)}&exp=${expiresAt.getTime()}&token=${reportToken}`;

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.EMAIL_SERVER_USER,
        pass: process.env.EMAIL_SERVER_PASSWORD,
      },
    });

    await transporter.sendMail({
      to: email,
      from: process.env.EMAIL_FROM,
      subject: "Kode OTP Login - Rulshop",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 10px;">
          <h2 style="color: #2563eb; margin-top: 0;">Verifikasi Login Rulshop</h2>
          <p>Kode OTP Anda adalah:</p>
          <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #111827; background: #eff6ff; padding: 12px; text-align: center; border-radius: 8px;">
            ${otp}
          </div>
          <p style="font-size: 13px; color: #4b5563;">Kode berlaku selama <b>2 menit</b>.</p>

          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;" />

          <p style="font-size: 14px; font-weight: bold; color: #111827; margin-bottom: 6px;">
            Apakah ini Anda?
          </p>
          <p style="font-size: 13px; color: #4b5563; margin-top: 0;">
            <b>Jika Ya:</b> Masukkan kode OTP di atas pada halaman verifikasi Rulshop untuk melanjutkan login.
          </p>
          <p style="font-size: 13px; color: #4b5563;">
            <b>Jika Bukan Anda:</b> Seseorang mengetahui password akun Anda. Segera blokir percobaan login ini dan amankan akun Anda:
          </p>
          <div style="margin-top: 12px;">
            <a href="${reportUrl}" style="display: inline-block; background: #dc2626; color: #ffffff; text-decoration: none; padding: 10px 16px; border-radius: 6px; font-size: 13px; font-weight: bold;">
              Bukan Saya — Blokir & Amankan Akun
            </a>
          </div>
        </div>
      `,
    });

    return NextResponse.json(
      {
        success: true,
        message: "OTP berhasil dikirim ke email kamu.",
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("Login OTP Error:", error);

    return NextResponse.json(
      { error: "Gagal mengirimkan kode OTP." },
      { status: 500 },
    );
  }
}
