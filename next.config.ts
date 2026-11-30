import type { NextConfig } from "next";

const securityHeaders = [
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  allowedDevOrigins: ["192.168.1.75"],

  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      {
        source: "/reset-password",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      ...["/api/:path*", "/care/:path*", "/core/:path*", "/family/:path*"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      })),
    ];
  },

  async redirects() {
    return [
      {
        source: "/manager/:path*",
        destination: "/care/manager/:path*",
        permanent: false,
      },
      {
        source: "/support/:path*",
        destination: "/care/support/:path*",
        permanent: false,
      },
      {
        source: "/platform/:path*",
        destination: "/core/:path*",
        permanent: false,
      },
      {
        source: "/api/platform/:path*",
        destination: "/api/core/:path*",
        permanent: false,
      },
      {
        source: "/api/admin/:path*",
        destination: "/api/care/admin/:path*",
        permanent: false,
      },
      {
        source: "/api/service-users/:path*",
        destination: "/api/care/service-users/:path*",
        permanent: false,
      },
      {
        source: "/api/family-users/:path*",
        destination: "/api/care/family-users/:path*",
        permanent: false,
      },
      {
        source: "/admin/reports",
        destination: "/care/manager/reports",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
