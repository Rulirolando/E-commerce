"use server";

import { AuthError } from "next-auth";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { signIn } from "../auth";
import nodemailer from "nodemailer";
import { redirect } from "next/navigation";
import { registerSchema } from "@/lib/zod";
import { ZodError } from "zod";
import crypto, { randomInt } from "crypto";

const ENCRYPTION_KEY =
  process.env.ENCRYPTION_KEY || "12345678901234567890123456789012";

// Fungsi untuk Enkripsi data sebelum disimpan ke database
function encrypt(text: string) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(
    "aes-256-cbc",
    Buffer.from(ENCRYPTION_KEY),
    iv,
  );
  let encrypted = cipher.update(text);
  encrypted = Buffer.concat([encrypted, cipher.final()]);
  return iv.toString("hex") + ":" + encrypted.toString("hex");
}

// Fungsi untuk Dekripsi data dari database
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

export interface RegisterState {
  error?: string;
  success?: boolean;
}

export async function registerUser(
  prevState: RegisterState | null,
  formData: FormData,
): Promise<RegisterState | undefined> {
  let userEmail = "";
  try {
    const data = Object.fromEntries(formData.entries());

    const password = typeof data.password === "string" ? data.password : "";

    const passwordRegex =
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\s]).{8,}$/;

    if (!passwordRegex.test(password)) {
      return {
        error:
          "Password minimal 8 karakter dan harus mengandung huruf kecil, huruf besar, angka, serta simbol.",
      };
    }

    const validated = registerSchema.parse(data);
    const normalizedEmail = validated.email.trim().toLowerCase();
    const normalizedUsername = validated.username.trim();
    userEmail = normalizedEmail;

    // Cek email & username yang sudah ada di tabel User (karena terenkripsi, dekripsi saat dicek)
    const allUsers = await prisma.user.findMany({
      select: { id: true, email: true, username: true },
    });

    const existingUser = allUsers.find(
      (u) => decrypt(u.email).toLowerCase() === normalizedEmail,
    );
    if (existingUser) {
      return { error: "Email sudah digunakan" };
    }

    const existingUsername = allUsers.find(
      (u) =>
        decrypt(u.username).toLowerCase() === normalizedUsername.toLowerCase(),
    );
    if (existingUsername) {
      return { error: "Username sudah digunakan" };
    }

    const hashedPassword = await bcrypt.hash(validated.password, 10);
    const otp = randomInt(100000, 1000000).toString();
    const encryptedUsername = encrypt(normalizedUsername);
    const encryptedEmail = encrypt(normalizedEmail);

    // Cari record OTP berdasarkan email yang didekripsi
    const existingOtpList = await prisma.otp.findMany({
      where: { type: "REGISTER" },
    });
    const existingOtp = existingOtpList.find(
      (item) => decrypt(item.email).toLowerCase() === normalizedEmail,
    );

    if (existingOtp) {
      await prisma.otp.update({
        where: { id: existingOtp.id },
        data: {
          username: encryptedUsername,
          email: encryptedEmail,
          password: hashedPassword,
          code: otp,
          attempts: 0,
          blocked: false,
          expiresAt: new Date(Date.now() + 2 * 60 * 1000),
        },
      });
    } else {
      await prisma.otp.create({
        data: {
          username: encryptedUsername,
          email: encryptedEmail,
          password: hashedPassword,
          code: otp,
          expiresAt: new Date(Date.now() + 2 * 60 * 1000),
          type: "REGISTER",
          attempts: 0,
          blocked: false,
        },
      });
    }

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.EMAIL_SERVER_USER,
        pass: process.env.EMAIL_SERVER_PASSWORD,
      },
    });
    await transporter.sendMail({
      to: normalizedEmail,
      from: process.env.EMAIL_FROM,
      subject: "Kode Verifikasi Rulshop",
      html: `<h2>Verifikasi Akun</h2><p>Kode OTP Anda adalah: <b>${otp}</b></p>`,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return { error: error.issues[0].message };
    }

    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }

    return { error: "Terjadi kesalahan saat mendaftar" };
  }

  redirect(`/auth/verify?email=${encodeURIComponent(userEmail)}`);
}

export async function googleSignIn() {
  await signIn("google", { redirectTo: "/" });
}

export async function loginWithOtpAction(
  email: string,
  password: string,
  otp: string,
) {
  try {
    await signIn("credentials", {
      email,
      password,
      otp,
      redirect: false,
    });
    return { success: true };
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        error:
          "OTP salah, kedaluwarsa, atau diblokir. Coba lagi atau kirim ulang OTP.",
      };
    }
    console.error("loginWithOtpAction error:", error);
    return { error: "Terjadi kesalahan pada server." };
  }
}

export async function resendLoginOtpAction(email: string) {
  try {
    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail) {
      return { error: "Email tidak ditemukan." };
    }

    const allUsers = await prisma.user.findMany({
      select: { id: true, email: true },
    });
    const user = allUsers.find(
      (u) => decrypt(u.email).toLowerCase() === normalizedEmail,
    );

    if (!user) {
      return { error: "Akun dengan email tersebut tidak ditemukan." };
    }

    const existingList = await prisma.otp.findMany({
      where: { type: "LOGIN" },
    });
    const existing = existingList.find(
      (item) => decrypt(item.email).toLowerCase() === normalizedEmail,
    );

    if (existing) {
      const sentAt = existing.expiresAt.getTime() - 2 * 60 * 1000;
      if (Date.now() - sentAt < 30 * 1000) {
        return { error: "Tunggu sebentar sebelum meminta OTP baru." };
      }
    }

    const otp = randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + 2 * 60 * 1000);
    const encryptedEmail = encrypt(normalizedEmail);

    if (existing) {
      await prisma.otp.update({
        where: { id: existing.id },
        data: {
          email: encryptedEmail,
          code: otp,
          expiresAt,
          attempts: 0,
          blocked: false,
        },
      });
    } else {
      await prisma.otp.create({
        data: {
          email: encryptedEmail,
          code: otp,
          type: "LOGIN",
          expiresAt,
          attempts: 0,
          blocked: false,
        },
      });
    }

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.EMAIL_SERVER_USER,
        pass: process.env.EMAIL_SERVER_PASSWORD,
      },
    });

    await transporter.sendMail({
      to: normalizedEmail,
      from: process.env.EMAIL_FROM,
      subject: "Kode OTP Login Baru - Rulshop",
      html: `
        <h2>Verifikasi Login Rulshop</h2>
        <p>Kode OTP login baru Anda: <b>${otp}</b></p>
        <p>Kode berlaku selama 2 menit dan diblokir setelah 3 kali percobaan salah.</p>
      `,
    });

    return { success: true };
  } catch (error) {
    console.error("Resend Login OTP Error:", error);
    return { error: "Gagal mengirim ulang OTP login." };
  }
}

export async function verifyOtpAction(email: string, code: string) {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = code.trim();

    if (!normalizedEmail || !/^\d{6}$/.test(normalizedCode)) {
      return { error: "Masukkan kode OTP 6 angka yang valid." };
    }

    const candidates = await prisma.otp.findMany({
      where: {
        code: normalizedCode,
        type: "REGISTER",
        blocked: false,
        attempts: { lt: 3 },
        expiresAt: {
          gt: new Date(),
        },
      },
    });

    const otpRecord = candidates.find(
      (item) => decrypt(item.email).toLowerCase() === normalizedEmail,
    );

    if (!otpRecord) {
      return {
        error: "Kode OTP salah atau sudah kedaluwarsa. Gunakan kode terbaru.",
      };
    }

    const allUsers = await prisma.user.findMany({
      select: { id: true, email: true, username: true },
    });

    const existingUser = allUsers.find(
      (u) => decrypt(u.email).toLowerCase() === normalizedEmail,
    );

    if (existingUser) {
      await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          emailVerified: new Date(),
        },
      });
    } else {
      if (!otpRecord.username || !otpRecord.password) {
        return {
          error: "Data pendaftaran tidak ditemukan. Silakan daftar kembali.",
        };
      }

      const plainUsername = decrypt(otpRecord.username).toLowerCase();
      const existingUsername = allUsers.find(
        (u) => decrypt(u.username).toLowerCase() === plainUsername,
      );

      if (existingUsername) {
        return {
          error: "Username sudah digunakan. Silakan daftar kembali.",
        };
      }

      const encryptedEmail = encrypt(normalizedEmail);

      // Username dan email tetap terenkripsi di tabel User
      await prisma.user.create({
        data: {
          username: otpRecord.username,
          email: encryptedEmail,
          password: otpRecord.password,
          emailVerified: new Date(),
        },
      });
    }

    await prisma.otp.delete({
      where: { id: otpRecord.id },
    });

    return { success: true };
  } catch (error) {
    console.error("Verify OTP Error:", error);
    return { error: "Gagal memverifikasi OTP. Silakan coba lagi." };
  }
}

export async function resendOtpAction(email: string) {
  try {
    if (!email) return { error: "Email tidak ditemukan" };

    const normalizedEmail = email.trim().toLowerCase();
    const newOtp = randomInt(100000, 1000000).toString();
    const encryptedEmail = encrypt(normalizedEmail);

    const existingList = await prisma.otp.findMany({
      where: { type: "REGISTER" },
    });
    const existingOtp = existingList.find(
      (item) => decrypt(item.email).toLowerCase() === normalizedEmail,
    );

    if (existingOtp) {
      await prisma.otp.update({
        where: { id: existingOtp.id },
        data: {
          email: encryptedEmail,
          code: newOtp,
          expiresAt: new Date(Date.now() + 2 * 60 * 1000),
          attempts: 0,
          blocked: false,
        },
      });
    } else {
      await prisma.otp.create({
        data: {
          email: encryptedEmail,
          code: newOtp,
          type: "REGISTER",
          expiresAt: new Date(Date.now() + 2 * 60 * 1000),
          attempts: 0,
          blocked: false,
        },
      });
    }

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.EMAIL_SERVER_USER,
        pass: process.env.EMAIL_SERVER_PASSWORD,
      },
    });

    await transporter.sendMail({
      to: normalizedEmail,
      from: process.env.EMAIL_FROM,
      subject: "Kode Verifikasi Baru - Rulshop",
      html: `<h2>Verifikasi Akun Rulshop</h2><p>Kode OTP baru Anda: <b>${newOtp}</b></p><p>Kode ini berlaku selama 2 menit.</p>`,
    });

    return { success: true };
  } catch (error) {
    console.error("Resend OTP Error:", error);
    return { error: "Gagal mengirim ulang kode OTP" };
  }
}
