import "dotenv/config";
import { createHash, randomBytes } from "crypto";
import { prisma } from "../lib/prisma";

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

async function main() {
  // 1. Ganti nama & URL callback sesuai aplikasi teman Anda
  const clientName = "Website Teman SSO";
  const redirectUris = [
    "https://glowskinbeauty.web.id/sso/callback.php",
    // "https://web-teman.com/api/auth/sso/callback",
  ];

  // 2. Generate clientId & clientSecret acak
  const clientId = `cli_${randomBytes(16).toString("hex")}`;
  const rawClientSecret = `sec_${randomBytes(24).toString("hex")}`;
  const hashedSecret = sha256(rawClientSecret);

  // 3. Simpan ke tabel OAuthClient (yang disimpan ke DB adalah hash-nya)
  const created = await prisma.oAuthClient.create({
    data: {
      name: clientName,
      clientId,
      clientSecret: hashedSecret,
      redirectUris,
    },
  });

  console.log("=== OAuth Client Berhasil Dibuat ===");
  console.log("ID Record   :", created.id);
  console.log("Client Name :", created.name);
  console.log("Client ID   :", clientId);
  console.log(
    "Client Secret (BERIKAN KE TEMAN ANDA, JANGAN SIMPAN DI REPO PUBLIK):",
  );
  console.log(rawClientSecret);
  console.log("Redirect URIs:", created.redirectUris);
}

main()
  .catch((err) => {
    console.error("Gagal membuat OAuthClient:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
