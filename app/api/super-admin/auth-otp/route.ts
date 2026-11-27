import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import nodemailer from "nodemailer";
import { randomInt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { encrypt, decrypt } from "@/lib/encryption";

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_SERVER_USER,
    pass: process.env.EMAIL_SERVER_PASSWORD,
  },
});

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function safeDecrypt(value: string | null | undefined): string {
  if (!value) return "";

  try {
    return decrypt(value);
  } catch {
    return value;
  }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[char];
  });
}

async function findUserByPlainEmail(plainEmail: string) {
  const target = normalizeEmail(plainEmail);

  const users = await prisma.user.findMany();

  return (
    users.find((user) => normalizeEmail(safeDecrypt(user.email)) === target) ||
    null
  );
}

async function findOtpByPlainEmail(plainEmail: string) {
  const target = normalizeEmail(plainEmail);

  const otps = await prisma.otp.findMany();

  return (
    otps.find(
      (record) => normalizeEmail(safeDecrypt(record.email)) === target,
    ) || null
  );
}

function compareOtp(storedOtp: string, submittedOtp: string) {
  const a = Buffer.from(String(storedOtp).trim());
  const b = Buffer.from(String(submittedOtp).trim());

  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  try {
    const { action, email, password, otp } = await req.json();

    // ==========================================
    // TAHAP 1: VALIDASI EMAIL DAN PASSWORD
    // ==========================================
    if (action === "request_otp") {
      if (
        typeof email !== "string" ||
        typeof password !== "string" ||
        !email.trim() ||
        !password
      ) {
        return NextResponse.json(
          { message: "Email dan password wajib diisi." },
          { status: 400 },
        );
      }

      const cleanEmail = normalizeEmail(email);

      const user = await findUserByPlainEmail(cleanEmail);

      if (!user || user.role !== "SUPER_ADMIN" || !user.password) {
        return NextResponse.json(
          { message: "Email atau password salah." },
          { status: 401 },
        );
      }

      // Periksa password dengan bcrypt.
      const passwordValid = await bcrypt.compare(password, user.password);

      if (!passwordValid) {
        return NextResponse.json(
          { message: "Email atau password salah." },
          { status: 401 },
        );
      }

      // ==========================================
      // PERIKSA PEMBLOKIRAN OTP
      // ==========================================
      const existingOtp = await findOtpByPlainEmail(cleanEmail);
      const now = new Date();

      if (existingOtp?.blocked) {
        const blockDuration = 2 * 60 * 1000;

        const timeElapsed = now.getTime() - existingOtp.createdAt.getTime();

        if (timeElapsed < blockDuration) {
          const remainingSeconds = Math.ceil(
            (blockDuration - timeElapsed) / 1000,
          );

          return NextResponse.json(
            {
              message: `Terlalu banyak percobaan salah. Silakan tunggu ${Math.ceil(
                remainingSeconds / 60,
              )} menit lagi.`,
            },
            { status: 429 },
          );
        }
      }

      // ==========================================
      // BUAT OTP BARU
      // ==========================================
      const generatedOtp = randomInt(100000, 1000000).toString();

      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

      // Email tetap dienkripsi.
      const encryptedEmail = encrypt(cleanEmail);

      // OTP sengaja disimpan plaintext.
      const plainOtpCode = generatedOtp;

      const username = safeDecrypt(user.username) || "Super Admin";

      // ==========================================
      // SIMPAN OTP KE DATABASE
      // ==========================================
      if (existingOtp) {
        await prisma.otp.update({
          where: {
            id: existingOtp.id,
          },
          data: {
            email: encryptedEmail,
            username: user.username || "",
            password: "",
            code: plainOtpCode,
            type: "LOGIN",
            expiresAt,
            attempts: 0,
            blocked: false,
            createdAt: now,
          },
        });
      } else {
        await prisma.otp.create({
          data: {
            email: encryptedEmail,
            username: user.username || "",
            password: "",
            code: plainOtpCode,
            type: "LOGIN",
            expiresAt,
            attempts: 0,
            blocked: false,
          },
        });
      }

      // ==========================================
      // KIRIM OTP KE GMAIL
      // ==========================================
      try {
        await transporter.sendMail({
          from: `"Rulshop Security" <${
            process.env.EMAIL_FROM || process.env.EMAIL_SERVER_USER
          }>`,
          to: cleanEmail,
          subject: "Kode OTP Login Super Admin - Rulshop",
          html: `
            <div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">
              <h2 style="color: #4f46e5;">
                Verifikasi Login Super Admin
              </h2>

              <p>Halo, <b>${escapeHtml(username)}</b>.</p>

              <p>
                Berikut kode OTP untuk masuk ke Dashboard
                Super Admin Rulshop:
              </p>

              <div style="
                background: #f3f4f6;
                padding: 15px;
                text-align: center;
                font-size: 24px;
                font-weight: bold;
                letter-spacing: 5px;
                color: #1f2937;
                border-radius: 8px;
                margin: 20px 0;
              ">
                ${generatedOtp}
              </div>

              <p>
                Kode berlaku selama <b>5 menit</b>.
                Jangan berikan kode ini kepada siapa pun.
              </p>
            </div>
          `,
        });
      } catch (mailError) {
        console.error("Gagal mengirim email OTP:", mailError);

        // Hapus OTP yang baru dibuat jika email gagal dikirim.
        await prisma.otp.deleteMany({
          where: {
            email: encryptedEmail,
            type: "LOGIN",
          },
        });

        return NextResponse.json(
          {
            message: "Gagal mengirim email OTP. Periksa konfigurasi SMTP Anda.",
          },
          { status: 500 },
        );
      }

      return NextResponse.json({
        success: true,
        message: "Kode OTP berhasil dikirim ke Gmail Anda.",
      });
    }

    // ==========================================
    // TAHAP 2: VERIFIKASI OTP
    // ==========================================
    if (action === "verify_otp") {
      if (
        typeof email !== "string" ||
        typeof otp !== "string" ||
        !/^\d{6}$/.test(otp.trim())
      ) {
        return NextResponse.json(
          { message: "Email dan kode OTP 6 digit wajib diisi." },
          { status: 400 },
        );
      }

      const cleanEmail = normalizeEmail(email);

      const record = await findOtpByPlainEmail(cleanEmail);

      if (!record) {
        return NextResponse.json(
          {
            message: "Data OTP tidak ditemukan. Silakan minta kode baru.",
          },
          { status: 400 },
        );
      }

      if (record.blocked || record.attempts >= 3) {
        return NextResponse.json(
          {
            message: "Terlalu banyak percobaan salah. Silakan tunggu 2 menit.",
          },
          { status: 429 },
        );
      }

      if (record.expiresAt <= new Date()) {
        return NextResponse.json(
          { message: "Kode OTP sudah kedaluwarsa." },
          { status: 400 },
        );
      }

      // OTP dibandingkan langsung karena disimpan plaintext.
      if (!compareOtp(record.code, otp)) {
        const newAttempts = record.attempts + 1;

        await prisma.otp.update({
          where: {
            id: record.id,
          },
          data: {
            attempts: newAttempts,
            blocked: newAttempts >= 3,
          },
        });

        if (newAttempts >= 3) {
          return NextResponse.json(
            {
              message: "Kode OTP salah 3 kali. Akses diblokir sementara.",
            },
            { status: 429 },
          );
        }

        return NextResponse.json(
          {
            message: `Kode OTP salah. Sisa percobaan: ${3 - newAttempts}`,
          },
          { status: 400 },
        );
      }

      await prisma.otp.delete({
        where: {
          id: record.id,
        },
      });

      return NextResponse.json({
        success: true,
        message: "OTP valid.",
      });
    }

    return NextResponse.json(
      { message: "Aksi tidak dikenal." },
      { status: 400 },
    );
  } catch (error) {
    console.error("Super Admin OTP API Error:", error);

    return NextResponse.json(
      { message: "Terjadi kesalahan pada server." },
      { status: 500 },
    );
  }
}
