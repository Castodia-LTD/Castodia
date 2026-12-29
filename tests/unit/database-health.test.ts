import { describe, expect, it, vi } from "vitest";
import { summarizeChecks, unknownChecks } from "@/lib/core/health/status";
import { getDatabaseHealth } from "@/lib/core/health/server";

const now = Date.parse("2026-12-29T12:00:00Z");
const job = (name: string, conclusion: string, completed_at = "2026-12-29T06:17:00Z") => ({
  name, conclusion, completed_at, status: "completed",
});

describe("database health monitoring", () => {
  it("reports each completed check independently", () => {
    expect(summarizeChecks([job("Production", "success"), job("Staging", "failure")], now)
      .map(check => check.status)).toEqual(["healthy", "failed"]);
  });

  it("does not show green for overdue, absent, cancelled or invalid checks", () => {
    expect(summarizeChecks([job("Production", "success", "2026-12-29T00:17:00Z")], now)
      .map(check => check.status)).toEqual(["stale", "unknown"]);
    expect(summarizeChecks([job("Production", "cancelled"), job("Staging", "success", "invalid")], now))
      .toEqual(unknownChecks());
  });

  it("returns unknown if GitHub cannot provide monitoring history", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    try { expect(await getDatabaseHealth()).toEqual(unknownChecks()); }
    finally { vi.unstubAllGlobals(); }
  });
});
