import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";

import {
  contentSecurityPolicy,
  contentSecurityPolicyMode,
} from "@/lib/security/content-security-policy";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const mode = contentSecurityPolicyMode();
  const path = request.nextUrl.pathname;
  if (!mode || path === "/api" || path.startsWith("/api/")) {
    return updateSession(request);
  }

  const policy = contentSecurityPolicy(
    randomBytes(16).toString("base64"),
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
  );
  const response = await updateSession(request, policy);
  response.headers.set(
    mode === "enforce" ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only",
    policy,
  );
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/care/:path*",
    "/core/:path*",
    "/family/:path*",
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
