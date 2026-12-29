import { latestChecks, summarizeChecks, unknownChecks, type HealthCheck } from "./status";

import { getScheduledHealth } from "./scheduled-storage";

const repoApi = "https://api.github.com/repos/Castodia-LTD/Castodia";

async function githubJson(path: string) {
  const response = await fetch(repoApi + path, {
    headers: { Accept: "application/vnd.github+json" },
    next: { revalidate: 120 },
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Monitoring history unavailable");
  return response.json();
}

async function getGitHubHealth(): Promise<HealthCheck[]> {
  try {
    const history = await githubJson("/actions/workflows/supabase-health.yml/runs?branch=main&status=completed&per_page=10");
    const run = Array.isArray(history.workflow_runs)
      ? history.workflow_runs.find((item: { id?: unknown; event?: string }) =>
          Number.isSafeInteger(item.id) && (item.event === "schedule" || item.event === "workflow_dispatch"))
      : undefined;
    if (!run) return unknownChecks();
    const result = await githubJson("/actions/runs/" + run.id + "/jobs?filter=latest&per_page=10");
    return summarizeChecks(result.jobs).map(check => check.checkedAt ? {
      ...check, source: run.event === "schedule" ? "GitHub schedule" : "GitHub manual",
    } : check);
  } catch {
    return unknownChecks();
  }
}

export async function getDatabaseHealth(): Promise<HealthCheck[]> {
  const [scheduled, github] = await Promise.all([getScheduledHealth(), getGitHubHealth()]);
  return latestChecks(scheduled, github);
}
