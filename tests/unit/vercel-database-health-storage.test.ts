import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@vercel/blob", () => mocks);
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
import { getScheduledHealth, saveScheduledHealth } from "@/lib/core/health/scheduled-storage";
import { unknownChecks } from "@/lib/core/health/status";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("CASTODIA_HEALTH_STORE_ID", "store_mock");
});
afterEach(() => vi.unstubAllEnvs());

it("writes only status metadata to a private store using the scoped store ID", async () => {
  const checks = [{ environment: "Production" as const, status: "healthy" as const, checkedAt: new Date().toISOString() }];
  await saveScheduledHealth(checks);
  expect(mocks.put).toHaveBeenCalledWith("database-health/latest.json", JSON.stringify(checks), expect.objectContaining({
    access: "private", storeId: "store_mock", allowOverwrite: true, addRandomSuffix: false,
  }));
  expect(mocks.put.mock.calls[0][2]).not.toHaveProperty("token");
});

it("returns unknown in previews without contacting storage", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  expect(await getScheduledHealth()).toEqual(unknownChecks());
  expect(mocks.get).not.toHaveBeenCalled();
});
