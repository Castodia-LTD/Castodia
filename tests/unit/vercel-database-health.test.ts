import { afterEach, describe, expect, it, vi } from "vitest";
import { runScheduledHealth } from "@/lib/core/health/probe";
import { latestChecks, summarizeScheduledChecks, unknownChecks } from "@/lib/core/health/status";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("independent database health schedule", () => {
  it("uses only publishable keys, fixed projects, HEAD and zero rows", async () => {
    vi.stubEnv("CASTODIA_HEALTH_PRODUCTION_PUBLISHABLE_KEY", "sb_publishable_test_prod");
    vi.stubEnv("CASTODIA_HEALTH_STAGING_PUBLISHABLE_KEY", "sb_publishable_test_stage");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 200 })
      .mockResolvedValueOnce({ status: 401 });
    vi.stubGlobal("fetch", fetchMock);
    expect((await runScheduledHealth()).map(x => x.status)).toEqual(["healthy", "failed"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(1,
      "https://ijlvsfypeesmlognujbs.supabase.co/rest/v1/organisation_modules?select=module_key&limit=0",
      expect.objectContaining({ method: "HEAD", headers: { apikey: "sb_publishable_test_prod" }, redirect: "error" }));
    expect(fetchMock).toHaveBeenNthCalledWith(2,
      "https://agmgwwktarkmjkaagkpk.supabase.co/rest/v1/organisation_modules?select=module_key&limit=0",
      expect.objectContaining({ method: "HEAD", headers: { apikey: "sb_publishable_test_stage" }, redirect: "error" }));
  });

  it("rejects privileged or missing keys without any network calls", async () => {
    vi.stubEnv("CASTODIA_HEALTH_PRODUCTION_PUBLISHABLE_KEY", "sb_secret_test");
    vi.stubEnv("CASTODIA_HEALTH_STAGING_PUBLISHABLE_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await runScheduledHealth()).map(x => x.status)).toEqual(["failed", "failed"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preserves an overdue Vercel check even when GitHub has a newer result", () => {
    const now = Date.parse("2026-12-29T12:00:00Z");
    const scheduled = summarizeScheduledChecks([
      { environment: "Production", status: "healthy", checkedAt: "2026-12-29T00:00:00Z" },
      { environment: "Staging", status: "failed", checkedAt: "2026-12-29T10:00:00Z" },
    ], now);
    const combined = latestChecks(scheduled, [
      { environment: "Production", status: "healthy", checkedAt: "2026-12-29T11:00:00Z", source: "GitHub manual" },
      ...unknownChecks().slice(1),
    ]);
    expect(combined[0]).toMatchObject({ status: "healthy", source: "GitHub manual", vercel: { status: "stale" } });
    expect(combined[1]).toMatchObject({ status: "failed", source: "Vercel schedule" });
    expect(summarizeScheduledChecks([{ environment: "Production", status: "healthy", checkedAt: "bad" }], now))
      .toEqual(unknownChecks());
  });
});
