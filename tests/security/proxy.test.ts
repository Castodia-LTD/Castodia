import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";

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
