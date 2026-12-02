import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { auth } from "@/app/auth";
import { prisma } from "@/lib/prisma";

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function buildSsoCallbackUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error("Domain / URL website wajib diisi.");
  }

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^localhost(:\d+)?(\/|$)/i.test(trimmed) ||
        /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(trimmed)
      ? `http://${trimmed}`
      : `https://${trimmed}`;

  const parsed = new URL(withProtocol);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error(`Protokol tidak valid: ${rawInput}`);
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  if (!/\/sso\/callback\.php$/i.test(cleanPath)) {
    parsed.pathname = `${cleanPath}/sso/callback.php`;
  } else {
    parsed.pathname = cleanPath;
  }

  return parsed.toString();
}

function normalizeCallbackUrls(rawInputs: unknown[]): string[] {
  const results: string[] = [];
  for (const item of rawInputs) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    results.push(buildSsoCallbackUrl(trimmed));
  }
  return Array.from(new Set(results));
}

async function canAccessClient(
  clientOwnerId: string | null | undefined,
  clientId: string,
  userId: string,
  userRole?: string | null,
  userEmail?: string | null,
): Promise<boolean> {
  if (clientOwnerId && clientOwnerId === userId) {
    return true;
  }

  const role = String(userRole || "").toUpperCase();
  const ownerEmail = (process.env.SSO_OWNER_EMAIL || "").trim().toLowerCase();
  const isOwner =
    role === "ADMIN" ||
    role === "SUPER_ADMIN" ||
    (ownerEmail && userEmail && ownerEmail === userEmail.toLowerCase());

  if (isOwner) {
    return true;
  }

  const linkedAuthCode = await prisma.oAuthAuthCode.findFirst({
    where: {
      clientId,
      userId,
    },
    select: { id: true },
  });

  return Boolean(linkedAuthCode);
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const currentUserId: string = session.user.id;
    const { id } = await context.params;

    const client = await prisma.oAuthClient.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        clientId: true,
        redirectUris: true,
        ownerId: true,
        createdAt: true,
      },
    });

    if (!client) {
      return NextResponse.json(
        { error: "Website SSO tidak ditemukan." },
        { status: 404 },
      );
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: currentUserId },
      select: { role: true, email: true },
    });

    const allowed = await canAccessClient(
      client.ownerId,
      client.clientId,
      currentUserId,
      dbUser?.role,
      dbUser?.email,
    );

    if (!allowed) {
      return NextResponse.json(
        { error: "Anda tidak memiliki akses ke website SSO ini." },
        { status: 403 },
      );
    }

    return NextResponse.json({ client }, { status: 200 });
  } catch (err) {
    console.error("GET /api/oauth/clients/[id] error:", err);
    return NextResponse.json(
      { error: "Gagal mengambil detail website SSO." },
      { status: 500 },
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const currentUserId: string = session.user.id;
    const { id } = await context.params;

    const existing = await prisma.oAuthClient.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Website SSO tidak ditemukan." },
        { status: 404 },
      );
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: currentUserId },
      select: { role: true, email: true },
    });

    const allowed = await canAccessClient(
      existing.ownerId,
      existing.clientId,
      currentUserId,
      dbUser?.role,
      dbUser?.email,
    );

    if (!allowed) {
      return NextResponse.json(
        { error: "Anda tidak memiliki akses ke website SSO ini." },
        { status: 403 },
      );
    }

    const body = await req.json();
    const updateData: {
      name?: string;
      redirectUris?: string[];
      clientSecret?: string;
    } = {};

    if (typeof body.name === "string") {
      const trimmed = body.name.trim();
      if (!trimmed || trimmed.length > 100) {
        return NextResponse.json(
          { error: "Nama website wajib diisi (maksimal 100 karakter)." },
          { status: 400 },
        );
      }
      updateData.name = trimmed;
    }

    if (Array.isArray(body.redirectUris)) {
      let cleanedUris: string[] = [];
      try {
        cleanedUris = normalizeCallbackUrls(body.redirectUris);
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof Error ? err.message : "Format domain tidak valid.",
          },
          { status: 400 },
        );
      }

      if (cleanedUris.length === 0) {
        return NextResponse.json(
          { error: "Minimal satu domain wajib diisi." },
          { status: 400 },
        );
      }

      updateData.redirectUris = cleanedUris;
    }

    let newRawSecret: string | null = null;
    if (body.rotateSecret === true) {
      newRawSecret = `sec_${randomBytes(24).toString("hex")}`;
      updateData.clientSecret = sha256(newRawSecret);
    }

    const updated = await prisma.oAuthClient.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        name: true,
        clientId: true,
        redirectUris: true,
        ownerId: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      {
        client: updated,
        ...(newRawSecret ? { clientSecret: newRawSecret } : {}),
      },
      { status: 200 },
    );
  } catch (err) {
    console.error("PATCH /api/oauth/clients/[id] error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui website SSO." },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const currentUserId: string = session.user.id;
    const { id } = await context.params;

    const existing = await prisma.oAuthClient.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Website SSO tidak ditemukan." },
        { status: 404 },
      );
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: currentUserId },
      select: { role: true, email: true },
    });

    const allowed = await canAccessClient(
      existing.ownerId,
      existing.clientId,
      currentUserId,
      dbUser?.role,
      dbUser?.email,
    );

    if (!allowed) {
      return NextResponse.json(
        { error: "Anda tidak memiliki akses untuk menghapus website SSO ini." },
        { status: 403 },
      );
    }

    await prisma.oAuthClient.delete({
      where: { id },
    });

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (err) {
    console.error("DELETE /api/oauth/clients/[id] error:", err);
    return NextResponse.json(
      { error: "Gagal menghapus website SSO." },
      { status: 500 },
    );
  }
}
