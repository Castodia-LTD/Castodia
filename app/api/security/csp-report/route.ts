import { cspReportingEnabled } from "@/lib/security/content-security-policy";

const maxReportBytes = 16_384;
const maxReports = 20;
const directives = new Set([
  "base-uri", "connect-src", "default-src", "font-src", "form-action",
  "frame-ancestors", "frame-src", "img-src", "manifest-src", "media-src",
  "object-src", "script-src", "script-src-attr", "script-src-elem",
  "style-src", "style-src-attr", "style-src-elem", "worker-src",
]);

function reply(status: number) {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function POST(request: Request) {
  if (!cspReportingEnabled()) return reply(404);

  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return reply(403);

  const mediaType = request.headers.get("content-type")?.split(";")[0].trim();
  if (mediaType !== "application/reports+json" && mediaType !== "application/csp-report") {
    return reply(415);
  }

  if (Number(request.headers.get("content-length")) > maxReportBytes) return reply(413);

  const reader = request.body?.getReader();
  if (!reader) return reply(400);

  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let body = "";
  let payload: unknown;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxReportBytes) {
        await reader.cancel();
        return reply(413);
      }
      body += decoder.decode(value, { stream: true });
    }
    payload = JSON.parse(body + decoder.decode());
  } catch {
    return reply(400);
  } finally {
    reader.releaseLock();
  }

  let reports: unknown[];
  if (mediaType === "application/reports+json") {
    if (!Array.isArray(payload)) return reply(400);
    reports = payload.slice(0, maxReports)
      .filter((entry) => isObject(entry) && entry.type === "csp-violation")
      .map((entry) => entry.body);
  } else {
    if (!isObject(payload) || !isObject(payload["csp-report"])) return reply(400);
    reports = [payload["csp-report"]];
  }

  const violations = new Set<string>();
  for (const report of reports) {
    if (!isObject(report)) continue;
    const directive = report.effectiveDirective ?? report["effective-directive"];
    if (typeof directive !== "string" || !directives.has(directive)) continue;
    const disposition = report.disposition === "enforce" || report.disposition === "report"
      ? report.disposition
      : "unknown";
    violations.add(`${directive}:${disposition}`);
  }

  // Browser reports can contain care-record URLs and script samples. Only log fixed values.
  if (violations.size) {
    console.warn(JSON.stringify({ event: "castodia_csp_violation", violations: [...violations] }));
  }
  return reply(204);
}
