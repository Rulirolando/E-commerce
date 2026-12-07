import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";

export const runtime = "nodejs";

const MAX_ATTEMPTS = 3;
const LOCK_DURATION_MS = 2 * 60 * 1000;

const ENCRYPTION_KEY =
  process.env.ENCRYPTION_KEY || "12345678901234567890123456789012";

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

export async function POST(req: Request) {
  try {
    const body = await req.json();

    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      return NextResponse.json(
        { message: "Semua field wajib diisi." },
        { status: 400 },
      );
    }

    const users = await prisma.user.findMany({
      select: {
        id: true,
        username: true,
        email: true,
        password: true,
        failedLoginAttempts: true,
        loginLockedUntil: true,
      },
    });

    const user = users.find(
      (u) => decrypt(u.email).trim().toLowerCase() === email,
    );

    if (!user || !user.password) {
      return NextResponse.json(
        { message: "Email atau password salah." },
        { status: 401 },
      );
    }

    // 1. Periksa apakah akun terkunci.
    if (user.loginLockedUntil) {
      const remainingMs = user.loginLockedUntil.getTime() - Date.now();

      if (remainingMs > 0) {
        const remainingSeconds = Math.ceil(remainingMs / 1000);

        return NextResponse.json(
          {
            message: `Akun terkunci. Silakan tunggu ${remainingSeconds} detik.`,
            locked: true,
            remainingSeconds,
          },
          { status: 429 },
        );
      }

      // Masa penguncian telah berakhir.
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          loginLockedUntil: null,
        },
      });
    }

    // 2. Periksa password.
    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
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
        const remainingSeconds = Math.ceil(LOCK_DURATION_MS / 1000);

        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: MAX_ATTEMPTS,
            loginLockedUntil: new Date(Date.now() + LOCK_DURATION_MS),
          },
        });

        return NextResponse.json(
          {
            message: "Password salah 3 kali. Akun dikunci selama 2 menit.",
            locked: true,
            remainingSeconds,
          },
          { status: 429 },
        );
      }

      const remainingAttempts = MAX_ATTEMPTS - updatedUser.failedLoginAttempts;

      return NextResponse.json(
        {
          message: `Email atau password salah. Sisa percobaan: ${remainingAttempts} kali.`,
          remainingAttempts,
        },
        { status: 401 },
      );
    }

    // 3. Password benar, reset penghitung.
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        loginLockedUntil: null,
      },
    });

    return NextResponse.json(
      {
        message: "Login berhasil.",
        user: {
          id: user.id,
          username: user.username,
          email,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("Login error:", error);

    return NextResponse.json(
      { message: "Terjadi kesalahan pada server." },
      { status: 500 },
    );
  }
}
