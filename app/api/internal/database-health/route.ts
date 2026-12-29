import { handleSchedule } from "@vercel/schedules";
import { runScheduledHealth, scheduleName } from "@/lib/core/health/probe";
import { saveScheduledHealth } from "@/lib/core/health/scheduled-storage";

export const maxDuration = 60;

// Vercel's private schedule/v1beta trigger prevents public invocation.
// Preview and development deployments must never probe or write production health.
export const POST = handleSchedule(async metadata => {
  if (process.env.VERCEL_ENV !== "production" || metadata.name !== scheduleName || metadata.source !== "static") return;
  const results = await runScheduledHealth();
  try {
    await saveScheduledHealth(results);
  } catch {
    console.error("Database health snapshot could not be saved.");
    throw new Error("Database health snapshot could not be saved.");
  }
  if (results.some(result => result.status === "failed")) {
    console.error("One or more database connectivity checks failed.");
    throw new Error("Database connectivity check failed.");
  }
});
