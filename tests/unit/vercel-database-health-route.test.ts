import { beforeEach, afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ run: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/core/health/probe", () => ({
  scheduleName: "castodia-database-health", runScheduledHealth: mocks.run,
}));
vi.mock("@/lib/core/health/scheduled-storage", () => ({ saveScheduledHealth: mocks.save }));
import { POST } from "@/app/api/internal/database-health/route";

function request(name = "castodia-database-health", source = "static") {
  return new Request("https://castodia.test/api/internal/database-health", {
    method: "POST",
    headers: {
      "ce-specversion": "1.0",
      "ce-type": "com.vercel.schedule.v1beta",
      "ce-id": "test-execution",
      "ce-source": "/test",
      "ce-vssscheduleid": "test-schedule",
      "ce-vssschedulename": name,
      "ce-vssnamespace": "default",
      "ce-vssschedulesource": source,
      "ce-vssexpression": "47 2,8,14,20 * * *",
      "ce-vssscheduledat": "2026-12-29T20:47:00Z",
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VERCEL_ENV", "production");
});
afterEach(() => vi.unstubAllEnvs());

it("rejects a plain POST without a valid schedule event", async () => {
  expect((await POST(new Request("https://castodia.test", { method: "POST" }))).status).toBe(400);
  expect(mocks.run).not.toHaveBeenCalled();
});

it("ignores non-production and unrelated schedules", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  expect((await POST(request())).status).toBe(200);
  vi.stubEnv("VERCEL_ENV", "production");
  expect((await POST(request("unrelated"))).status).toBe(200);
  expect(mocks.run).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
});

it("stores the results and reports probe failure without including secrets", async () => {
  const results = [{ environment: "Production", status: "failed", checkedAt: "2026-12-29T20:47:00Z" }];
  mocks.run.mockResolvedValue(results);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await expect(POST(request())).rejects.toThrow("Database connectivity check failed.");
    expect(mocks.save).toHaveBeenCalledWith(results);
  } finally { log.mockRestore(); }
});
