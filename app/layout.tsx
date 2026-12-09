import type { Metadata } from "next";
import "./globals.css";
import { SessionProvider } from "next-auth/react";
//import Script from "next/script";
import { headers } from "next/headers";
import Providers from "./components/Providers";

export const metadata: Metadata = {
  title: "Rulshop",
  description: "Rulshop - Belanja Online Terlengkap dan Terpercaya",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `try{if(sessionStorage.getItem("rulshop_tab_replaced_lock")==="1"&&!location.pathname.startsWith("/auth/")&&!location.pathname.startsWith("/accessadmin/login")&&!location.pathname.startsWith("/accesssuperadmin/login")){location.replace("/auth/login?reason=tab_replaced");}}catch(e){}`,
          }}
        />
      </head>
      <body className="antialiased">
        <SessionProvider>
          <Providers>{children}</Providers>
        </SessionProvider>

        {/*  <Script
          src="https://app.sandbox.midtrans.com/snap/snap.js"
          data-client-key={process.env.MIDTRANS_CLIENT_KEY}
          nonce={nonce}
          strategy="afterInteractive"
        /> */}
      </body>
    </html>
  );
}
