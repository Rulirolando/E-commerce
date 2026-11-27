import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { encrypt, decrypt } from "@/lib/encryption";

// POST: Menyimpan atau memperbarui profil toko
export async function POST(req: Request) {
  try {
    const { userId, namaToko, deskripsi, alamat, noTelp, fotoToko } =
      await req.json();

    if (!userId || !namaToko || !alamat || !noTelp) {
      return NextResponse.json(
        { message: "Nama toko, alamat, dan nomor telepon wajib diisi." },
        { status: 400 },
      );
    }

    const encryptedAlamat = encrypt(String(alamat).trim());
    const encryptedNoTelp = encrypt(String(noTelp).trim());

    const store = await prisma.store.upsert({
      where: { userId },
      update: {
        namaToko,
        deskripsi,
        alamat: encryptedAlamat,
        noTelp: encryptedNoTelp,
        fotoToko,
      },
      create: {
        userId,
        namaToko,
        deskripsi,
        alamat: encryptedAlamat,
        noTelp: encryptedNoTelp,
        fotoToko,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Profil toko berhasil diperbarui.",
        store: {
          ...store,
          alamat: store.alamat ? decrypt(store.alamat) : "",
          noTelp: store.noTelp ? decrypt(store.noTelp) : "",
        },
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("Store API Error:", error);
    return NextResponse.json(
      { message: "Terjadi kesalahan pada server saat menyimpan toko." },
      { status: 500 },
    );
  }
}

// GET: Mengambil data toko berdasarkan userId
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("userId");

    if (!userId) {
      return NextResponse.json(
        { message: "User ID diperlukan." },
        { status: 400 },
      );
    }

    const store = await prisma.store.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            username: true,
            email: true,
            imgProfile: true,
          },
        },
      },
    });

    if (!store) {
      return NextResponse.json({}, { status: 200 });
    }

    return NextResponse.json(
      {
        ...store,
        alamat: store.alamat ? decrypt(store.alamat) : "",
        noTelp: store.noTelp ? decrypt(store.noTelp) : "",
        user: store.user
          ? {
              ...store.user,
              username: store.user.username ? decrypt(store.user.username) : "",
              email: store.user.email ? decrypt(store.user.email) : "",
            }
          : null,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("Get Store API Error:", error);
    return NextResponse.json(
      { message: "Gagal mengambil data toko." },
      { status: 500 },
    );
  }
}
