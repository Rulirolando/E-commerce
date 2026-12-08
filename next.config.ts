import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactCompiler: true,

  async headers() {
    const isDev = process.env.NODE_ENV !== "production";

    const midtransScripts = [
      "https://app.sandbox.midtrans.com",
      "https://snap-assets.sandbox.midtrans.com",
      "https://app.midtrans.com",
      "https://snap-assets.midtrans.com",
    ];

    const midtransConnect = [
      "https://app.sandbox.midtrans.com",
      "https://api.sandbox.midtrans.com",
      "https://app.midtrans.com",
      "https://api.midtrans.com",
    ];

    const scriptSrc = [
      "'self'",
      "'unsafe-inline'",
      ...(isDev ? ["'unsafe-eval'"] : []),
      ...midtransScripts,
    ].join(" ");

    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              `script-src ${scriptSrc}`,
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "img-src 'self' data: blob: https://*.googleusercontent.com https://*.midtrans.com",
              "font-src 'self' data: https://fonts.gstatic.com",
              `connect-src 'self' https://accounts.google.com https://oauth2.googleapis.com ${midtransConnect.join(" ")}`,
              `frame-src 'self' https://accounts.google.com ${midtransScripts.join(" ")}`,
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self' https://accounts.google.com",
              "frame-ancestors 'none'",
              "upgrade-insecure-requests",
            ].join("; "),
          },
        ],
      },
    ];
  },

  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.googleusercontent.com",
      },
    ],
    unoptimized: true,
  },
};

export default nextConfig;