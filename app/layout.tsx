import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { contentSecurityPolicyMode } from "@/lib/security/content-security-policy";
import "./globals.css";

export const metadata: Metadata = {
  title: "Castodia",
  description: "Care records. Protected.",
  icons: {
    icon: "/icon.png",
    apple: "/icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Next.js can attach a per-request CSP nonce only during request-time rendering.
  if (contentSecurityPolicyMode()) await connection();

  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
