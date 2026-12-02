import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { auth } from "@/app/auth";
import { prisma } from "@/lib/prisma";

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function isRulshopOwner(sessionUser: {
  email?: string | null;
  role?: string | null;
}): boolean {
  const role = String(sessionUser?.role || "").toUpperCase();
  if (role === "ADMIN" || role === "SUPER_ADMIN") {
    return true;
  }

  const ownerEmail = (process.env.SSO_OWNER_EMAIL || "").trim().toLowerCase();
  const currentEmail = (sessionUser?.email || "").trim().toLowerCase();
  if (ownerEmail && currentEmail && ownerEmail === currentEmail) {
    return true;
  }

  return false;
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

export async function GET() {
  try {
    const session = await auth();
    const currentUserId = session?.user?.id ? String(session.user.id) : null;

    let ownerView = false;
    let userAuthClientIds = new Set<string>();

    if (currentUserId) {
      const [dbUser, userAuthCodes] = await Promise.all([
        prisma.user.findUnique({
          where: { id: currentUserId },
          select: { id: true, email: true, role: true },
        }),
        prisma.oAuthAuthCode.findMany({
          where: { userId: currentUserId },
          select: { clientId: true },
        }),
      ]);

      ownerView = isRulshopOwner({
        email: dbUser?.email || session?.user?.email,
        role:
          dbUser?.role ||
          (session?.user as { role?: string } | undefined)?.role,
      });

      userAuthClientIds = new Set(userAuthCodes.map((a) => a.clientId));
    }

    const rawClients = await prisma.oAuthClient.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        clientId: true,
        redirectUris: true,
        ownerId: true,
        createdAt: true,
      },
    });

    const clients = rawClients.map((client) => {
      const canManage = Boolean(
        currentUserId &&
        (ownerView ||
          (client.ownerId && client.ownerId === currentUserId) ||
          userAuthClientIds.has(client.clientId)),
      );

      return {
        id: client.id,
        name: client.name,
        clientId: client.clientId,
        redirectUris: client.redirectUris,
        ownerId: client.ownerId,
        createdAt: client.createdAt,
        canManage,
      };
    });

    return NextResponse.json(
      {
        clients,
        isOwnerView: ownerView,
        authenticated: Boolean(currentUserId),
      },
      { status: 200 },
    );
  } catch (err) {
    console.error("GET /api/oauth/clients error:", err);
    return NextResponse.json(
      { error: "Gagal memuat daftar website SSO." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu." },
        { status: 401 },
      );
    }

    const currentUserId: string = session.user.id;
    const body = await req.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";

    const rawInputs: unknown[] = Array.isArray(body.redirectUris)
      ? body.redirectUris
      : typeof body.domain === "string"
        ? [body.domain]
        : typeof body.redirectUri === "string"
          ? [body.redirectUri]
          : [];

    if (!name || name.length > 100) {
      return NextResponse.json(
        { error: "Nama website wajib diisi (maksimal 100 karakter)." },
        { status: 400 },
      );
    }

    let redirectUris: string[] = [];
    try {
      redirectUris = normalizeCallbackUrls(rawInputs);
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error ? err.message : "Format domain tidak valid.",
        },
        { status: 400 },
      );
    }

    if (redirectUris.length === 0) {
      return NextResponse.json(
        { error: "Minimal satu domain wajib diisi." },
        { status: 400 },
      );
    }

    const clientId = `cli_${randomBytes(16).toString("hex")}`;
    const rawClientSecret = `sec_${randomBytes(24).toString("hex")}`;
    const hashedSecret = sha256(rawClientSecret);

    const created = await prisma.oAuthClient.create({
      data: {
        name,
        clientId,
        clientSecret: hashedSecret,
        redirectUris,
        ownerId: currentUserId,
      },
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
        client: {
          ...created,
          canManage: true,
        },
        clientSecret: rawClientSecret,
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("POST /api/oauth/clients error:", err);
    return NextResponse.json(
      { error: "Gagal mendaftarkan website SSO baru." },
      { status: 500 },
    );
  }
}
