"use server";

import { AuthError } from "next-auth";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { signIn } from "../auth";
import nodemailer from "nodemailer";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { registerSchema } from "@/lib/zod";
import { ZodError } from "zod";
import crypto, { randomInt } from "crypto";
import {
  PENDING_AUTH_COOKIE,
  createLoginProof,
  getPendingAuthCookieOptions,
  sealPendingAuth,
  unsealPendingAuth,
} from "@/lib/pending-auth";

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

function sanitizeInternalCallbackUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "";
  }
  return trimmed;
}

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
  let safeCallbackUrl = "";

  try {
    const data = Object.fromEntries(formData.entries());
    safeCallbackUrl = sanitizeInternalCallbackUrl(data.callbackUrl);

    const csrfToken =
      typeof data.csrfToken === "string" ? data.csrfToken.trim() : "";
    if (!/^[a-f0-9]{32}$/i.test(csrfToken)) {
      return {
        error:
          "Token keamanan form tidak valid. Muat ulang halaman lalu coba lagi.",
      };
    }

    const acceptTerms =
      data.acceptTerms === "true" || data.acceptTerms === "on";
    if (!acceptTerms) {
      return {
        error: "Anda harus menyetujui Terms of Service terlebih dahulu.",
      };
    }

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
      html: `<h2>Verifikasi Akun</h2><p>Kode OTP Anda adalah: <b>${otp}</b></p><p>Kode berlaku selama 2 menit.</p>`,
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

  const cookieStore = await cookies();
  cookieStore.set(
    PENDING_AUTH_COOKIE,
    sealPendingAuth({
      purpose: "register",
      email: userEmail,
      exp: Date.now() + 10 * 60 * 1000,
    }),
    getPendingAuthCookieOptions(10 * 60),
  );

  const verifyUrl = safeCallbackUrl
    ? `/auth/verify?purpose=register&callbackUrl=${encodeURIComponent(safeCallbackUrl)}`
    : "/auth/verify?purpose=register";

  redirect(verifyUrl);
}

export async function getPendingAuthInfoAction() {
  const cookieStore = await cookies();
  const pending = unsealPendingAuth(
    cookieStore.get(PENDING_AUTH_COOKIE)?.value,
  );
  if (!pending) {
    return { email: "", purpose: "" };
  }
  return { email: pending.email, purpose: pending.purpose };
}

export async function googleSignIn(formData?: FormData) {
  const safeCallbackUrl =
    sanitizeInternalCallbackUrl(formData?.get("callbackUrl")) || "/";
  await signIn("google", { redirectTo: safeCallbackUrl });
}

export async function loginWithOtpAction(otp: string) {
  try {
    const cookieStore = await cookies();
    const pending = unsealPendingAuth(
      cookieStore.get(PENDING_AUTH_COOKIE)?.value,
    );

    if (!pending || pending.purpose !== "login" || !pending.userId) {
      return {
        error: "Sesi verifikasi login berakhir. Silakan login kembali.",
      };
    }

    const loginProof = createLoginProof(pending.email, pending.userId);

    await signIn("credentials", {
      email: pending.email,
      otp: otp.trim(),
      loginProof,
      redirect: false,
    });

    cookieStore.delete(PENDING_AUTH_COOKIE);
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

export async function resendLoginOtpAction(fallbackEmail?: string) {
  try {
    const cookieStore = await cookies();
    const pending = unsealPendingAuth(
      cookieStore.get(PENDING_AUTH_COOKIE)?.value,
    );
    const normalizedEmail = (
      pending?.purpose === "login" ? pending.email : fallbackEmail || ""
    )
      .trim()
      .toLowerCase();

    if (!normalizedEmail) {
      return { error: "Sesi verifikasi berakhir. Silakan login kembali." };
    }

    const allUsers = await prisma.user.findMany({
      select: { id: true, email: true },
    });
    const user = allUsers.find(
      (u) => decrypt(u.email).toLowerCase() === normalizedEmail,
    );

    if (!user) {
      return { error: "Sesi verifikasi tidak valid. Silakan login kembali." };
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

    const otpRecord = existing
      ? await prisma.otp.update({
          where: { id: existing.id },
          data: {
            email: encryptedEmail,
            code: otp,
            expiresAt,
            attempts: 0,
            blocked: false,
          },
        })
      : await prisma.otp.create({
          data: {
            email: encryptedEmail,
            code: otp,
            type: "LOGIN",
            expiresAt,
            attempts: 0,
            blocked: false,
          },
        });

    const reportToken = crypto
      .createHmac("sha256", ENCRYPTION_KEY)
      .update(`${otpRecord.id}:${otp}:${expiresAt.getTime()}`)
      .digest("hex");

    const baseUrl = getBaseUrl();
    const reportUrl = `${baseUrl}/api/auth/report-unauthorized-login?email=${encodeURIComponent(
      normalizedEmail,
    )}&otpId=${encodeURIComponent(otpRecord.id)}&exp=${expiresAt.getTime()}&token=${reportToken}`;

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
        <div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 10px;">
          <h2 style="color: #2563eb; margin-top: 0;">Verifikasi Login Rulshop</h2>
          <p>Kode OTP login baru Anda adalah:</p>
          <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #111827; background: #eff6ff; padding: 12px; text-align: center; border-radius: 8px;">
            ${otp}
          </div>
          <p style="font-size: 13px; color: #4b5563;">Kode berlaku selama <b>2 menit</b> dan diblokir setelah 3 kali percobaan salah.</p>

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

    cookieStore.set(
      PENDING_AUTH_COOKIE,
      sealPendingAuth({
        purpose: "login",
        email: normalizedEmail,
        userId: user.id,
        exp: Date.now() + 5 * 60 * 1000,
      }),
      getPendingAuthCookieOptions(5 * 60),
    );

    return { success: true };
  } catch (error) {
    console.error("Resend Login OTP Error:", error);
    return { error: "Gagal mengirim ulang OTP login." };
  }
}

export async function verifyOtpAction(code: string, fallbackEmail?: string) {
  try {
    const cookieStore = await cookies();
    const pending = unsealPendingAuth(
      cookieStore.get(PENDING_AUTH_COOKIE)?.value,
    );
    const normalizedEmail = (
      pending?.purpose === "register" ? pending.email : fallbackEmail || ""
    )
      .trim()
      .toLowerCase();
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

    cookieStore.delete(PENDING_AUTH_COOKIE);
    return { success: true };
  } catch (error) {
    console.error("Verify OTP Error:", error);
    return { error: "Gagal memverifikasi OTP. Silakan coba lagi." };
  }
}

export async function resendOtpAction(fallbackEmail?: string) {
  try {
    const cookieStore = await cookies();
    const pending = unsealPendingAuth(
      cookieStore.get(PENDING_AUTH_COOKIE)?.value,
    );
    const normalizedEmail = (
      pending?.purpose === "register" ? pending.email : fallbackEmail || ""
    )
      .trim()
      .toLowerCase();

    if (!normalizedEmail) {
      return { error: "Sesi verifikasi berakhir. Silakan daftar kembali." };
    }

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

    cookieStore.set(
      PENDING_AUTH_COOKIE,
      sealPendingAuth({
        purpose: "register",
        email: normalizedEmail,
        exp: Date.now() + 10 * 60 * 1000,
      }),
      getPendingAuthCookieOptions(10 * 60),
    );

    return { success: true };
  } catch (error) {
    console.error("Resend OTP Error:", error);
    return { error: "Gagal mengirim ulang kode OTP" };
  }
}
