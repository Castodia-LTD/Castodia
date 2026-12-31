import { get, put } from "@vercel/blob";
import { unstable_cache } from "next/cache";
import { summarizeScheduledChecks, unknownChecks, type HealthCheck } from "./status";
import type { ScheduledResult } from "./probe";

const pathname = "database-health/latest.json";

export async function saveScheduledHealth(results: ScheduledResult[]) {
  const storeId = process.env.CASTODIA_HEALTH_STORE_ID;
  if (!storeId) throw new Error("Monitoring storage unavailable");
  await put(pathname, JSON.stringify(results), {
    storeId,
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60,
  });
}

// Cache raw metadata briefly across Core users, not the age-dependent status.
const readSnapshot = unstable_cache(async () => {
  const storeId = process.env.CASTODIA_HEALTH_STORE_ID;
  if (!storeId) return null;
  const result = await get(pathname, { access: "private", storeId, useCache: false });
  if (!result || result.statusCode !== 200 || result.blob.size > 4096) return null;
  return new Response(result.stream).json() as Promise<unknown>;
}, ["castodia-database-health-snapshot-v1"], { revalidate: 120 });

export async function getScheduledHealth(): Promise<HealthCheck[]> {
  if (process.env.VERCEL_ENV !== "production" || !process.env.CASTODIA_HEALTH_STORE_ID) return unknownChecks();
  try {
    return summarizeScheduledChecks(await readSnapshot());
  } catch {
    return unknownChecks();
  }
}
