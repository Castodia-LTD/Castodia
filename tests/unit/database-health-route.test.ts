import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ requireCoreUser: vi.fn(), getDatabaseHealth: vi.fn() }));
vi.mock("@/lib/core/auth/requireCoreUser", () => ({ requireCoreUser: mocks.requireCoreUser }));
vi.mock("@/lib/core/health/server", () => ({ getDatabaseHealth: mocks.getDatabaseHealth }));
import { GET } from "@/app/api/core/health/route";

const request = () => new NextRequest("https://castodia.test/api/core/health");
beforeEach(() => {
  mocks.getDatabaseHealth.mockResolvedValue([{ environment: "Production", status: "healthy", checkedAt: null }]);
});
it.each([401, 403])("denies unauthorized callers (%s) before fetching monitoring history", async status => {
  mocks.requireCoreUser.mockResolvedValue({ error: Response.json({}, { status }) });
  const response = await GET(request());
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(mocks.getDatabaseHealth).not.toHaveBeenCalled();
});
it("returns only monitoring data for authorized Core users without caching the authenticated response", async () => {
  mocks.requireCoreUser.mockResolvedValue({ role: "castodia_admin" });
  const response = await GET(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ checks: [{ environment: "Production", status: "healthy", checkedAt: null }] });
});
