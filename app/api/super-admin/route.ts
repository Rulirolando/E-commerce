import { NextResponse } from "next/server";
import { auth } from "@/app/auth";
import { prisma } from "@/lib/prisma";
import nodemailer from "nodemailer";
import { randomInt } from "node:crypto";
import { encrypt, decrypt } from "@/lib/encryption";

export const runtime = "nodejs";

function createMailTransporter() {
  const user = process.env.EMAIL_SERVER_USER;
  const pass = process.env.EMAIL_SERVER_PASSWORD;

  if (!user || !pass) {
    throw new Error(
      "EMAIL_SERVER_USER atau EMAIL_SERVER_PASSWORD belum dikonfigurasi.",
    );
  }

  return nodemailer.createTransport({
    host: process.env.EMAIL_SERVER_HOST || "smtp.gmail.com",
    port: Number(process.env.EMAIL_SERVER_PORT) || 587,
    secure: Number(process.env.EMAIL_SERVER_PORT) === 465,
    auth: { user, pass },
  });
}

function isEncryptedFormat(value: string): boolean {
  const parts = value.split(":");
  if (parts.length !== 2) return false;
  const [iv, cipher] = parts;
  return (
    iv.length === 32 &&
    /^[0-9a-f]+$/i.test(iv) &&
    cipher.length > 0 &&
    /^[0-9a-f]+$/i.test(cipher)
  );
}

function safeDecrypt(value: string | null | undefined): string {
  if (!value) return "";
  if (!isEncryptedFormat(value)) {
    return value;
  }

  try {
    return decrypt(value);
  } catch (error) {
    console.error("Gagal mendekripsi field:", error);
    return value;
  }
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function checkSuperAdmin() {
  const session = await auth();

  if (!session?.user?.id || session.user.role !== "SUPER_ADMIN") {
    return {
      error: NextResponse.json(
        { message: "Akses ditolak. Khusus Super Admin." },
        { status: 403 },
      ),
    };
  }

  return { session };
}

// GET: Mengambil daftar USER dan ADMIN beserta adminCode-nya
export async function GET() {
  const access = await checkSuperAdmin();
  if (access.error) return access.error;

  try {
    const rawUsers = await prisma.user.findMany({
      where: {
        role: { in: ["USER", "ADMIN"] },
      },
      select: {
        id: true,
        username: true,
        email: true,
        role: true,
        adminCode: true,
      },
    });

    const users = rawUsers
      .map((u) => ({
        ...u,
        username: safeDecrypt(u.username),
        email: safeDecrypt(u.email),
        adminCode: u.adminCode ? safeDecrypt(u.adminCode) : null,
      }))
      .sort((a, b) => (a.username || "").localeCompare(b.username || ""));

    return NextResponse.json({ users });
  } catch (error) {
    console.error("Get users error:", error);
    return NextResponse.json(
      { message: "Gagal mengambil data pengguna." },
      { status: 500 },
    );
  }
}

// PATCH: Mengubah role USER <-> ADMIN dan mengirim email kode akses
export async function PATCH(request: Request) {
  const access = await checkSuperAdmin();
  if (access.error) return access.error;

  try {
    const body = await request.json();
    const userId = typeof body?.userId === "string" ? body.userId.trim() : "";
    const role = body?.role;

    if (!userId || (role !== "USER" && role !== "ADMIN")) {
      return NextResponse.json(
        { message: "ID pengguna atau role tidak valid." },
        { status: 400 },
      );
    }

    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        adminCode: true,
        email: true,
        username: true,
      },
    });

    if (!target) {
      return NextResponse.json(
        { message: "Pengguna tidak ditemukan." },
        { status: 404 },
      );
    }

    if (target.role === "SUPER_ADMIN") {
      return NextResponse.json(
        { message: "Role Super Admin tidak dapat diubah." },
        { status: 403 },
      );
    }

    const plainEmail = safeDecrypt(target.email).trim();
    const plainUsername = safeDecrypt(target.username).trim();

    let plainAdminCode: string | null = null;
    let encryptedAdminCode: string | null = null;

    if (role === "ADMIN") {
      const existingCode = target.adminCode
        ? safeDecrypt(target.adminCode).trim()
        : "";
      plainAdminCode = existingCode || randomInt(100000, 1000000).toString();
      encryptedAdminCode = encrypt(plainAdminCode);
    }

    const updatedRaw = await prisma.user.update({
      where: { id: userId },
      data: {
        role,
        adminCode: encryptedAdminCode,
      },
      select: {
        id: true,
        username: true,
        email: true,
        role: true,
        adminCode: true,
      },
    });

    const updatedUser = {
      ...updatedRaw,
      username: safeDecrypt(updatedRaw.username),
      email: safeDecrypt(updatedRaw.email),
      adminCode: updatedRaw.adminCode
        ? safeDecrypt(updatedRaw.adminCode)
        : null,
    };

    if (role === "ADMIN" && plainAdminCode) {
      if (!isValidEmail(plainEmail)) {
        return NextResponse.json({
          message: `Role diubah menjadi ADMIN, namun alamat email (${plainEmail || "kosong"}) tidak valid untuk dikirimi email. Kode akses: ${plainAdminCode}`,
          user: updatedUser,
        });
      }

      try {
        const transporter = createMailTransporter();
        const sender = process.env.EMAIL_FROM || process.env.EMAIL_SERVER_USER!;

        await transporter.sendMail({
          from: `"Rulshop Security" <${sender}>`,
          to: plainEmail,
          subject: "Hak Akses Admin Rulshop & Kode Akses",
          html: `
            <div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">
              <h2 style="color: #2563eb;">Selamat! Anda Diangkat Menjadi Admin</h2>
              <p>Halo, <b>${plainUsername || "Pengguna"}</b>,</p>
              <p>Super Admin telah memberikan hak akses <b>ADMIN</b> kepada akun Anda di Rulshop.</p>
              <p>Berikut adalah <b>Kode Akses Admin</b> Anda untuk melakukan login:</p>
              <div style="background: #f3f4f6; padding: 15px; text-align: center; font-size: 24px; font-weight: bold; letter-spacing: 5px; color: #1f2937; border-radius: 8px; margin: 20px 0;">
                ${plainAdminCode}
              </div>
              <p>Gunakan kode ini bersama email dan password Anda pada halaman login Admin.</p>
            </div>
          `,
        });
      } catch (mailError) {
        console.error("Gagal mengirim email kode akses admin:", mailError);
        return NextResponse.json({
          message: `Role diubah menjadi ADMIN, namun gagal mengirim email ke ${plainEmail}. Kode akses: ${plainAdminCode}`,
          user: updatedUser,
        });
      }
    }

    return NextResponse.json({
      message:
        role === "ADMIN"
          ? `Role diubah menjadi ADMIN. Kode akses telah dikirim ke Gmail: ${plainEmail}`
          : "Role berhasil dikembalikan menjadi USER.",
      user: updatedUser,
    });
  } catch (error) {
    console.error("Update user role error:", error);
    return NextResponse.json(
      { message: "Gagal mengubah role pengguna." },
      { status: 500 },
    );
  }
}

// DELETE: menghapus akun USER atau ADMIN
export async function DELETE(request: Request) {
  const access = await checkSuperAdmin();
  if (access.error) return access.error;

  try {
    const body = await request.json();
    const userId = typeof body?.userId === "string" ? body.userId.trim() : "";

    if (!userId) {
      return NextResponse.json(
        { message: "ID pengguna wajib diisi." },
        { status: 400 },
      );
    }

    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, email: true, role: true },
    });

    if (!target) {
      return NextResponse.json(
        { message: "Pengguna tidak ditemukan atau sudah dihapus." },
        { status: 404 },
      );
    }

    if (target.role === "SUPER_ADMIN") {
      return NextResponse.json(
        { message: "Akun SUPER_ADMIN tidak boleh dihapus." },
        { status: 403 },
      );
    }

    const plainUsername = safeDecrypt(target.username);
    const plainEmail = safeDecrypt(target.email);

    await prisma.user.delete({
      where: { id: target.id },
    });

    return NextResponse.json({
      success: true,
      message: `Akun ${plainUsername || plainEmail} berhasil dihapus.`,
      deletedUserId: target.id,
    });
  } catch (error) {
    console.error("Delete user error:", error);
    return NextResponse.json(
      { message: "Gagal menghapus akun pengguna." },
      { status: 500 },
    );
  }
}
