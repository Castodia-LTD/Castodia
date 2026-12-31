import { runScheduledHealth, scheduleName } from "@/lib/core/health/probe";
import { saveScheduledHealth } from "@/lib/core/health/scheduled-storage";

export const maxDuration = 60;

// Vercel's private schedule/v1beta trigger prevents public invocation.
// Preview and development deployments must never probe or write production health.
export async function POST(request: Request) {
  // Validate Vercel's documented CloudEvents envelope. The private function
  // trigger, not these headers, is the authentication boundary.
  const headers = request.headers;
  if (headers.get("ce-specversion") !== "1.0" ||
      headers.get("ce-type") !== "com.vercel.schedule.v1beta" ||
      !["ce-id", "ce-source", "ce-vssscheduleid", "ce-vssschedulename",
        "ce-vssnamespace", "ce-vssschedulesource", "ce-vssexpression",
        "ce-vssscheduledat"].every(name => headers.get(name)) ||
      !Number.isFinite(Date.parse(headers.get("ce-vssscheduledat") ?? ""))) {
    return new Response(null, { status: 400 });
  }
  if (process.env.VERCEL_ENV !== "production" ||
      headers.get("ce-vssschedulename") !== scheduleName ||
      headers.get("ce-vssschedulesource") !== "static" ||
      headers.get("ce-vssnamespace") !== "default") {
    return new Response(null, { status: 200 });
  }
  const results = await runScheduledHealth();
  try {
    await saveScheduledHealth(results);
  } catch {
    console.error("Database health snapshot could not be saved.");
    throw new Error("Database health snapshot could not be saved.");
  }
  console.info("Database connectivity:", results.map(result => result.environment + " " + result.status).join("; "));
  if (results.some(result => result.status === "failed")) {
    console.error("One or more database connectivity checks failed.");
    throw new Error("Database connectivity check failed.");
  }
  return new Response(null, { status: 200 });
}
