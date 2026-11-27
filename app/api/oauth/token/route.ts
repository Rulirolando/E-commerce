import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const grantType = String(body.grant_type || "");
    const code = String(body.code || "");
    const redirectUri = String(body.redirect_uri || "");
    const clientId = String(body.client_id || "");
    const clientSecret = String(body.client_secret || "");

    if (
      grantType !== "authorization_code" ||
      !code ||
      !redirectUri ||
      !clientId ||
      !clientSecret
    ) {
      return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    }

    const client = await prisma.oAuthClient.findUnique({
      where: { clientId },
    });

    if (!client || sha256(clientSecret) !== client.clientSecret) {
      return NextResponse.json({ error: "invalid_client" }, { status: 401 });
    }

    const authCode = await prisma.oAuthAuthCode.findUnique({
      where: { code },
    });

    if (
      !authCode ||
      authCode.clientId !== client.clientId ||
      authCode.redirectUri !== redirectUri ||
      authCode.usedAt !== null ||
      authCode.expiresAt <= new Date()
    ) {
      return NextResponse.json({ error: "invalid_grant" }, { status: 400 });
    }

    // Tandai code sudah dipakai agar tidak bisa digunakan ulang
    await prisma.oAuthAuthCode.update({
      where: { id: authCode.id },
      data: { usedAt: new Date() },
    });

    // Untuk produksi, simpan token di DB/Redis atau tandatangani JWT dengan secret khusus OAuth
    const accessToken = randomBytes(32).toString("hex");
    const expiresIn = 3600;
    const expiresAt = new Date(Date.now() + expiresIn * 1000);

    await prisma.oAuthAccessToken.create({
      data: {
        token: accessToken,
        clientId: client.clientId,
        userId: authCode.userId,
        scope: authCode.scope,
        expiresAt,
      },
    });

    return NextResponse.json({
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: expiresIn,
      scope: authCode.scope,
    });
  } catch (err) {
    console.error("OAuth Token Error:", err);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
