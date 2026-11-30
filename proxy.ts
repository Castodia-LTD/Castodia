import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";

import {
  contentSecurityPolicy,
  contentSecurityPolicyMode,
  cspReportGroup,
  cspReportPath,
  cspReportingEnabled,
} from "@/lib/security/content-security-policy";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const mode = contentSecurityPolicyMode();
  const path = request.nextUrl.pathname;
  if (!mode || path === "/api" || path.startsWith("/api/")) {
    return updateSession(request);
  }

  const reporting = cspReportingEnabled();
  const scriptPolicy = contentSecurityPolicy(
    randomBytes(16).toString("base64"),
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
  );
  const policy = reporting
    ? `${scriptPolicy}; report-to ${cspReportGroup}; report-uri ${cspReportPath}`
    : scriptPolicy;
  const response = await updateSession(request, policy);
  if (reporting) {
    const endpoint = new URL(cspReportPath, request.nextUrl.origin);
    response.headers.set("Reporting-Endpoints", `${cspReportGroup}="${endpoint.href}"`);
  }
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
