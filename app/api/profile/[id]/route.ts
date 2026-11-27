import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { encrypt, decrypt } from "@/lib/encryption";

function safeDecrypt(value: string | null | undefined): string {
  if (!value) return "";
  try {
    return decrypt(value);
  } catch {
    return value;
  }
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json({ message: "ID user kosong" }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { id: id },
      select: {
        id: true,
        username: true,
        email: true,
        nama: true,
        noTelp: true,
        tanggalLahir: true,
        jenisKelamin: true,
        imgProfile: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { message: "User tidak ditemukan" },
        { status: 404 },
      );
    }

    return NextResponse.json({
      ...user,
      username: safeDecrypt(user.username),
      email: safeDecrypt(user.email),
      nama: safeDecrypt(user.nama),
      noTelp: safeDecrypt(user.noTelp),
    });
  } catch (err) {
    console.error("PROFILE API ERROR:", err);
    return NextResponse.json(
      { message: "Gagal mengambil data user" },
      { status: 500 },
    );
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { nama, email, telepon, tanggalLahir, gender, foto } =
      await req.json();
    const { id } = await params;

    if (!id) {
      return NextResponse.json({ message: "ID user kosong" }, { status: 400 });
    }

    const targetUser = await prisma.user.findFirst({
      where: {
        OR: [{ id: id }, { username: id }],
      },
      select: {
        id: true,
        email: true,
        username: true,
        nama: true,
        noTelp: true,
      },
    });

    if (!targetUser) {
      return NextResponse.json(
        { message: "User tidak ditemukan" },
        { status: 404 },
      );
    }

    const normalizedEmail =
      typeof email === "string" ? email.trim().toLowerCase() : "";

    if (normalizedEmail) {
      const otherUsers = await prisma.user.findMany({
        where: { NOT: { id: targetUser.id } },
        select: { id: true, email: true },
      });

      const emailExists = otherUsers.find(
        (u) => safeDecrypt(u.email).trim().toLowerCase() === normalizedEmail,
      );

      if (emailExists) {
        return NextResponse.json(
          { message: "Email sudah digunakan oleh user lain" },
          { status: 400 },
        );
      }
    }

    const encryptedEmail = normalizedEmail
      ? encrypt(normalizedEmail)
      : targetUser.email;

    const encryptedNama =
      typeof nama === "string" && nama.trim() !== ""
        ? encrypt(nama.trim())
        : targetUser.nama;

    const encryptedNoTelp =
      typeof telepon === "string" && telepon.trim() !== ""
        ? encrypt(telepon.trim())
        : targetUser.noTelp;

    const updatedUser = await prisma.user.update({
      where: { id: targetUser.id },
      data: {
        nama: encryptedNama,
        email: encryptedEmail,
        imgProfile: foto,
        noTelp: encryptedNoTelp,
        tanggalLahir: tanggalLahir ? new Date(tanggalLahir) : null,
        jenisKelamin: gender,
      },
      select: {
        id: true,
        username: true,
        email: true,
        nama: true,
        noTelp: true,
        tanggalLahir: true,
        jenisKelamin: true,
        imgProfile: true,
      },
    });

    return NextResponse.json(
      {
        ...updatedUser,
        username: safeDecrypt(updatedUser.username),
        email: safeDecrypt(updatedUser.email),
        nama: safeDecrypt(updatedUser.nama),
        noTelp: safeDecrypt(updatedUser.noTelp),
      },
      { status: 200 },
    );
  } catch (err) {
    console.error("UPDATE PROFILE PATCH API ERROR:", err);
    return NextResponse.json(
      { message: "Gagal mengupdate data user" },
      { status: 500 },
    );
  }
}
