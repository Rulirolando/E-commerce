import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/encryption";

function safeDecrypt(value: string | null | undefined): string {
  if (!value) return "";
  try {
    return decrypt(value);
  } catch {
    return value;
  }
}

// Contoh sederhana membaca userId dari token/header (sesuaikan dengan penyimpanan accessToken Anda)
export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user_id")?.trim();
  if (!userId) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      username: true,
      nama: true,
      imgProfile: true,
      role: true,
    },
  });

  if (!user) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  return NextResponse.json({
    sub: user.id,
    email: safeDecrypt(user.email),
    username: safeDecrypt(user.username),
    name: safeDecrypt(user.nama) || safeDecrypt(user.username),
    picture: user.imgProfile || null,
    // Jangan otomatis menyamakan role ADMIN/SUPER_ADMIN ke website teman tanpa izin eksplisit
    role:
      user.role === "SUPER_ADMIN" || user.role === "ADMIN" ? "USER" : user.role,
  });
}
