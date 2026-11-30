import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST } from "@/app/api/security/csp-report/route";

const url = "https://castodia.test/api/security/csp-report";

function request(type: string, body: string, headers?: HeadersInit) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", type);
  return new Request(url, { method: "POST", headers: requestHeaders, body });
}

beforeEach(() => vi.stubEnv("CASTODIA_CSP_REPORTING", "true"));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("logs only allowlisted metadata from modern and legacy reports", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  const received = await POST(request("application/reports+json", JSON.stringify([
    { type: "csp-violation", url: "https://castodia.test/private/fixture", body: {
      effectiveDirective: "script-src-elem", disposition: "enforce",
      sample: "private fixture", blockedURL: "https://example.test/private/fixture",
    } },
    { type: "csp-violation", body: { effectiveDirective: "script-src-elem", disposition: "enforce" } },
    { type: "csp-violation", body: { effectiveDirective: "untrusted", disposition: "report" } },
  ]), { origin: "https://castodia.test" }));
  expect(received.status).toBe(204);
  expect(received.headers.get("Cache-Control")).toBe("no-store");
  expect(log).toHaveBeenNthCalledWith(1, '{"event":"castodia_csp_violation","violations":["script-src-elem:enforce"]}');

  expect((await POST(request("application/csp-report; charset=UTF-8", JSON.stringify({
    "csp-report": { "effective-directive": "img-src", disposition: "report", "document-uri": url + "?private=fixture" },
  })))).status).toBe(204);
  expect(log).toHaveBeenNthCalledWith(2, '{"event":"castodia_csp_violation","violations":["img-src:report"]}');
  expect(log).toHaveBeenCalledTimes(2);
});

test("rejects wrong origin, format and oversized bodies without logging", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect((await POST(request("application/reports+json", "[]", { origin: "https://example.test" }))).status).toBe(403);
  expect((await POST(request("application/json", "{}"))).status).toBe(415);
  expect((await POST(request("application/reports+json", "{"))).status).toBe(400);
  expect((await POST(request("application/reports+json", "x".repeat(16_385)))).status).toBe(413);
  expect(log).not.toHaveBeenCalled();
});

test("keeps the collection route disabled without an explicit setting", async () => {
  vi.stubEnv("CASTODIA_CSP_REPORTING", undefined);
  expect((await POST(request("application/reports+json", "[]"))).status).toBe(404);
});
