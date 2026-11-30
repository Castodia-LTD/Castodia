import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  getUser: vi.fn(),
  signOut: vi.fn(),
  single: vi.fn(),
  limit: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));

import { updateSession } from "@/lib/supabase/proxy";
import { proxy } from "@/proxy";

const request = (path: string) => new NextRequest("https://castodia.test" + path);

beforeEach(() => {
  mocks.getUser.mockResolvedValue({ data: { user: { id: "fixture" } } });
  mocks.from.mockReturnValue({
    select: () => {
      const query = { eq: () => query, single: mocks.single, limit: mocks.limit };
      return query;
    },
  });
  mocks.createServerClient.mockImplementation((_url, _key, config) => {
    mocks.signOut.mockImplementation(async () => {
      config.cookies.setAll([{ name: "fixture-session", value: "", options: { maxAge: 0 } }], { "Cache-Control": "private, no-store" });
    });
    return { auth: { getUser: mocks.getUser, signOut: mocks.signOut }, from: mocks.from };
  });
});

afterEach(() => vi.unstubAllEnvs());

test.each([
  ["report-only", "content-security-policy-report-only", "content-security-policy"],
  ["enforce", "content-security-policy", "content-security-policy-report-only"],
])("uses the same fresh nonce for rendering and the %s header", async (mode, header, otherHeader) => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CASTODIA_CSP_MODE", mode);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://castodia.test:8443/project");

  const response = await proxy(request("/login"));
  const policy = response.headers.get(header);
  expect(policy).toMatch(/'nonce-[A-Za-z0-9+/]{22}=='/);
  expect(policy).toContain("connect-src 'self' https://castodia.test:8443 wss://castodia.test:8443");
  expect(policy).not.toContain("'unsafe-eval'");
  expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.has(otherHeader)).toBe(false);
  expect((await proxy(request("/login"))).headers.get(header)).not.toBe(policy);
  expect((await proxy(request("/api/core"))).headers.has(header)).toBe(false);
});

test("keeps the rendering nonce and session cookies when Supabase refreshes a session", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CASTODIA_CSP_MODE", "report-only");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://castodia.test");
  mocks.createServerClient.mockImplementationOnce((_url, _key, config) => ({
    auth: {
      async getUser() {
        config.cookies.setAll([{ name: "fixture-session", value: "refreshed", options: { secure: true } }], {});
        return { data: { user: { id: "fixture" } } };
      },
    },
  }));

  const response = await proxy(request("/login"));
  const policy = response.headers.get("content-security-policy-report-only");
  expect(policy).toContain("'strict-dynamic'");
  expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
  expect(response.headers.get("x-middleware-request-cookie")).toContain("fixture-session=refreshed");
  expect(response.cookies.get("fixture-session")?.secure).toBe(true);
});

test("advertises the same-origin CSP collector only when reporting is enabled", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CASTODIA_CSP_MODE", "enforce");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://castodia.test");
  vi.stubEnv("CASTODIA_CSP_REPORTING", undefined);
  expect((await proxy(request("/login"))).headers.has("reporting-endpoints")).toBe(false);

  vi.stubEnv("CASTODIA_CSP_REPORTING", "true");
  const response = await proxy(request("/login"));
  expect(response.headers.get("reporting-endpoints")).toBe('castodia-csp="https://castodia.test/api/security/csp-report"');
  expect(response.headers.get("content-security-policy")).toContain("report-to castodia-csp; report-uri /api/security/csp-report");
});

test.each([
  ["manager", "/care/manager"],
  ["manager", "/care/support"],
  ["support", "/care/support"],
  ["castodia_owner", "/core"],
])("allows active %s to %s", async (role, path) => {
  mocks.single.mockResolvedValue({ data: { role, is_active: true } });
  expect((await updateSession(request(path))).headers.get("x-middleware-next")).toBe("1");
});

test.each([
  ["support", "/care/manager"],
  ["manager", "/core"],
])("redirects %s away from %s", async (role, path) => {
  mocks.single.mockResolvedValue({ data: { role, is_active: true } });
  expect((await updateSession(request(path))).status).toBe(307);
});

test.each([
  [null, "profile_not_found"],
  [{ role: "manager", is_active: false }, "account_inactive"],
  [{ role: "support", is_active: null }, "account_inactive"],
  [{ role: "unexpected", is_active: true }, "invalid_role"],
])("clears the session for an invalid profile", async (profile, error) => {
  mocks.single.mockResolvedValue({ data: profile });
  const response = await updateSession(request("/care/manager"));
  expect(response.headers.get("location")).toBe("https://castodia.test/login?error=" + error);
  expect(response.cookies.get("fixture-session")?.maxAge).toBe(0);
});

test("redirects an unauthenticated or expired session before loading a profile", async () => {
  mocks.getUser.mockResolvedValue({ data: { user: null }, error: new Error("Expired session") });
  const response = await updateSession(request("/care/support?person=fixture"));
  expect(response.headers.get("location")).toBe("https://castodia.test/login");
  expect(mocks.from).not.toHaveBeenCalled();
});

test("preserves active family access using a separate membership lookup", async () => {
  mocks.limit.mockResolvedValue({ data: [{ id: "family-fixture" }] });
  expect((await updateSession(request("/family"))).headers.get("x-middleware-next")).toBe("1");
  expect(mocks.from).toHaveBeenCalledExactlyOnceWith("family_users");
});
