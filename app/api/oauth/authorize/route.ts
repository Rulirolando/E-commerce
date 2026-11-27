import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { auth } from "@/app/auth"; // sesuaikan path auth.ts Anda
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const clientId = searchParams.get("client_id")?.trim() || "";
  const redirectUri = searchParams.get("redirect_uri")?.trim() || "";
  const responseType = searchParams.get("response_type")?.trim() || "";
  const scope = searchParams.get("scope")?.trim() || "openid profile email";
  const state = searchParams.get("state")?.trim() || "";

  if (!clientId || !redirectUri || responseType !== "code") {
    return NextResponse.json(
      {
        error: "invalid_request",
        error_description: "Parameter OAuth tidak valid.",
      },
      { status: 400 },
    );
  }

  const client = await prisma.oAuthClient.findUnique({
    where: { clientId },
  });

  if (!client || !client.redirectUris.includes(redirectUri)) {
    return NextResponse.json(
      {
        error: "unauthorized_client",
        error_description: "Client atau redirect_uri tidak terdaftar.",
      },
      { status: 400 },
    );
  }

  const session = await auth();
  if (!session?.user?.id) {
    const publicOrigin = (
      process.env.NEXTAUTH_URL || "https://rulshop.tech"
    ).replace(/\/+$/, "");

    const currentUrl = new URL(req.url);
    const authorizeUrl = new URL(`${publicOrigin}/api/oauth/authorize`);
    authorizeUrl.search = currentUrl.search;

    const loginUrl = new URL(`${publicOrigin}/auth/login`);
    loginUrl.searchParams.set("callbackUrl", authorizeUrl.toString());

    return NextResponse.redirect(loginUrl.toString());
  }

  const code = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 2 * 60 * 1000); // Berlaku 2 menit

  await prisma.oAuthAuthCode.create({
    data: {
      code,
      clientId: client.clientId,
      userId: session.user.id,
      redirectUri,
      scope,
      expiresAt,
    },
  });

  const targetUrl = new URL(redirectUri);
  targetUrl.searchParams.set("code", code);
  if (state) {
    targetUrl.searchParams.set("state", state);
  }

  return NextResponse.redirect(targetUrl.toString());
}
