export const environments = ["Production", "Staging"] as const;
export type HealthEnvironment = (typeof environments)[number];
export type HealthStatus = "healthy" | "failed" | "stale" | "unknown";
export type HealthCheck = {
  environment: HealthEnvironment;
  status: HealthStatus;
  checkedAt: string | null;
  source?: "Vercel schedule" | "GitHub schedule" | "GitHub manual";
  vercel?: { status: HealthStatus; checkedAt: string };
};

const staleAfterMs = 9 * 60 * 60 * 1000;

export function unknownChecks(): HealthCheck[] {
  return environments.map(environment => ({ environment, status: "unknown", checkedAt: null }));
}

export function summarizeChecks(jobs: unknown, now = Date.now()): HealthCheck[] {
  if (!Array.isArray(jobs)) return unknownChecks();
  return environments.map(environment => {
    const job = jobs.find(item => item?.name === environment && item.status === "completed");
    const checked = typeof job?.completed_at === "string" ? Date.parse(job.completed_at) : NaN;
    if (!Number.isFinite(checked) || checked > now || !["success", "failure", "timed_out"].includes(job?.conclusion)) {
      return { environment, status: "unknown", checkedAt: null };
    }
    return {
      environment,
      checkedAt: new Date(checked).toISOString(),
      status: now - checked > staleAfterMs ? "stale" : job.conclusion === "success" ? "healthy" : "failed",
    };
  });
}

export function summarizeScheduledChecks(snapshot: unknown, now = Date.now()): HealthCheck[] {
  if (!Array.isArray(snapshot) || snapshot.length !== environments.length) return unknownChecks();
  return environments.map(environment => {
    const matches = snapshot.filter(item => item?.environment === environment);
    const item = matches[0];
    const checked = typeof item?.checkedAt === "string" ? Date.parse(item.checkedAt) : NaN;
    if (matches.length !== 1 || !Number.isFinite(checked) || checked > now ||
        !["healthy", "failed"].includes(item?.status)) {
      return { environment, status: "unknown", checkedAt: null };
    }
    return {
      environment,
      checkedAt: new Date(checked).toISOString(),
      status: now - checked > staleAfterMs ? "stale" : item.status,
      source: "Vercel schedule",
    };
  });
}

export function latestChecks(primary: HealthCheck[], fallback: HealthCheck[]): HealthCheck[] {
  return environments.map(environment => {
    const a = primary.find(check => check.environment === environment);
    const b = fallback.find(check => check.environment === environment);
    const latest = a?.checkedAt && (!b?.checkedAt || Date.parse(a.checkedAt) >= Date.parse(b.checkedAt))
      ? a : b ?? a ?? { environment, status: "unknown" as const, checkedAt: null };
    return a?.checkedAt ? { ...latest, vercel: { status: a.status, checkedAt: a.checkedAt } } : latest;
  });
}
