// Tambah redirect_uri baru ke OAuthClient yang SUDAH ada (tanpa membuat client baru).
// Pakai:  npx tsx scripts/add-oauth-redirect-uri.ts <client_id> <redirect_uri>
// Contoh: npx tsx scripts/add-oauth-redirect-uri.ts cli_abc123 http://localhost/warung-secure/sso/callback.php
import "dotenv/config";
import { prisma } from "../lib/prisma";

async function main() {
  const [clientId, redirectUri] = process.argv.slice(2);
  if (!clientId || !redirectUri) {
    console.error("Pemakaian: npx tsx scripts/add-oauth-redirect-uri.ts <client_id> <redirect_uri>");
    process.exit(1);
  }
  new URL(redirectUri); // lempar error jika bukan URL valid

  const client = await prisma.oAuthClient.findUnique({ where: { clientId } });
  if (!client) {
    console.error("client_id tidak ditemukan:", clientId);
    process.exit(1);
  }
  if (client.redirectUris.includes(redirectUri)) {
    console.log("redirect_uri sudah terdaftar, tidak ada perubahan.");
    return;
  }
  const updated = await prisma.oAuthClient.update({
    where: { clientId },
    data: { redirectUris: { push: redirectUri } },
  });
  console.log("Redirect URIs sekarang:", updated.redirectUris);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
