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

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const accessToken = match?.[1]?.trim();

  if (!accessToken) {
    return NextResponse.json(
      {
        error: "invalid_token",
        error_description: "Bearer token tidak ditemukan.",
      },
      { status: 401 },
    );
  }

  const tokenRecord = await prisma.oAuthAccessToken.findUnique({
    where: { token: accessToken },
  });

  if (!tokenRecord || tokenRecord.expiresAt <= new Date()) {
    return NextResponse.json(
      {
        error: "invalid_token",
        error_description: "Access token tidak valid atau kedaluwarsa.",
      },
      { status: 401 },
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: tokenRecord.userId },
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
    email_verified: true,
    username: safeDecrypt(user.username),
    name: safeDecrypt(user.nama) || safeDecrypt(user.username),
    picture: user.imgProfile || null,
    role:
      user.role === "SUPER_ADMIN" || user.role === "ADMIN" ? "USER" : user.role,
  });
}
