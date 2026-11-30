export const cspReportPath = "/api/security/csp-report";
export const cspReportGroup = "castodia-csp";

export function cspReportingEnabled() {
  return process.env.CASTODIA_CSP_REPORTING === "true";
}

export function contentSecurityPolicyMode() {
  if (process.env.NODE_ENV !== "production") return null;

  const mode = process.env.CASTODIA_CSP_MODE;
  if (mode === "enforce" || mode === "report-only") return mode;
  if (!mode && process.env.CASTODIA_CSP_REPORT_ONLY === "true") return "report-only";
  return null;
}

export function contentSecurityPolicy(nonce: string, supabaseUrl: string) {
  const supabase = new URL(supabaseUrl);
  const websocket = new URL(supabase.origin);
  websocket.protocol = supabase.protocol === "https:" ? "wss:" : "ws:";

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${supabase.origin}`,
    `connect-src 'self' ${supabase.origin} ${websocket.origin}`,
  ].join("; ");
}
