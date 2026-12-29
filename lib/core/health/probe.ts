import { environments, type HealthEnvironment } from "./status";

const targets = {
  Production: { project: "ijlvsfypeesmlognujbs", key: "CASTODIA_HEALTH_PRODUCTION_PUBLISHABLE_KEY" },
  Staging: { project: "agmgwwktarkmjkaagkpk", key: "CASTODIA_HEALTH_STAGING_PUBLISHABLE_KEY" },
} as const;

export const scheduleName = "castodia-database-health";

export type ScheduledResult = {
  environment: HealthEnvironment;
  status: "healthy" | "failed";
  checkedAt: string;
};

async function probe(environment: HealthEnvironment): Promise<ScheduledResult> {
  const target = targets[environment];
  const key = process.env[target.key] ?? "";
  let healthy = false;
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    // Exactly the same record-free HEAD probe as the GitHub fallback.
    const url = "https://" + target.project + ".supabase.co/rest/v1/organisation_modules?select=module_key&limit=0";
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(url, {
          method: "HEAD",
          headers: { apikey: key },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        healthy = response.status === 200;
        if (healthy || response.status < 500 && response.status !== 429) break;
      } catch {
        // No raw errors, request headers or credentials are logged.
      }
    }
  }
  return { environment, status: healthy ? "healthy" : "failed", checkedAt: new Date().toISOString() };
}

export async function runScheduledHealth(): Promise<ScheduledResult[]> {
  return Promise.all(environments.map(probe));
}
