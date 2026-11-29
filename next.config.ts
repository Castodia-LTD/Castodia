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

// Opt in on a preview deployment and review browser CSP reports before enforcement.
if (process.env.CASTODIA_CSP_REPORT_ONLY === "true") {
  securityHeaders.push({
    key: "Content-Security-Policy-Report-Only",
    value: [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    ].join("; "),
  });
}

const nextConfig: NextConfig = {
  allowedDevOrigins: ["192.168.1.75"],

  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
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
