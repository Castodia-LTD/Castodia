export const environments = ["Production", "Staging"] as const;
export type HealthEnvironment = (typeof environments)[number];
export type HealthStatus = "healthy" | "failed" | "stale" | "unknown";
export type HealthCheck = {
  environment: HealthEnvironment;
  status: HealthStatus;
  checkedAt: string | null;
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
