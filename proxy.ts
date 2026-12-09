import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/app/auth";

export const proxy = auth((request: NextRequest) => {
  const isDev = process.env.NODE_ENV !== "production";

  /*
  const midtransHosts = [
    "https://app.sandbox.midtrans.com",
    "https://snap-assets.sandbox.midtrans.com",
    "https://app.midtrans.com",
    "https://snap-assets.midtrans.com",
  ];
  const midtransApi = [
    "https://api.sandbox.midtrans.com",
    "https://api.midtrans.com",
  ];
  */

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    // `img-src 'self' data: blob: https://*.googleusercontent.com ${midtransHosts.join(" ")}`,
    "img-src 'self' data: blob:",
    "font-src 'self' data: https://fonts.gstatic.com",
    // `connect-src 'self' https://accounts.google.com https://oauth2.googleapis.com ${[...midtransHosts, ...midtransApi].join(" ")}`,
    "connect-src 'self'",
    // `frame-src 'self' https://accounts.google.com ${midtransHosts.join(" ")}`,
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    // "form-action 'self' https://accounts.google.com",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");

  return response;
});

export const config = {
  matcher: [
    {
      source:
        "/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
