"use client";

import { useEffect, useState } from "react";
import { CastodiaBadge, CastodiaCard, CastodiaSection } from "@/components/castodia";
import { supabase } from "@/lib/supabase";
import { unknownChecks, type HealthCheck } from "@/lib/core/health/status";

const labels = {
  healthy: { text: "Healthy", variant: "success" },
  failed: { text: "Check failed", variant: "danger" },
  stale: { text: "Check overdue", variant: "warning" },
  unknown: { text: "Not verified", variant: "neutral" },
} as const;

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London",
  }).format(new Date(value)) + " (UK time)";
}

export default function DatabaseHealth() {
  const [checks, setChecks] = useState<HealthCheck[]>(unknownChecks);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Session unavailable");
        const response = await fetch("/api/core/health", {
          headers: { Authorization: "Bearer " + session.access_token },
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Health unavailable");
        const result = await response.json();
        if (!controller.signal.aborted) setChecks(result.checks);
      } catch {
        if (!controller.signal.aborted) setChecks(unknownChecks());
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    const timer = setInterval(load, 120_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, []);

  return (
    <CastodiaSection title="Database health" description="Vercel and GitHub check connectivity every six hours. Latest verified result shown. Not a full service-availability assessment.">
      <div className="grid gap-4 sm:grid-cols-2" aria-live="polite">
        {checks.map(check => (
          <CastodiaCard key={check.environment} padding="md">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold text-slate-950">{check.environment}</h3>
              <CastodiaBadge variant={loading ? "neutral" : labels[check.status].variant}>
                {loading ? "Loading…" : labels[check.status].text}
              </CastodiaBadge>
            </div>
            <p className="mt-2 text-sm text-slate-500">
              {check.checkedAt ? "Last check: " + formatTime(check.checkedAt) : "No verified check available"}
            </p>
            {check.source && <p className="mt-1 text-xs text-slate-500">Source: {check.source}</p>}
            <p className="mt-2 text-xs text-slate-500">
              Vercel schedule: {loading ? "Loading…" : check.vercel
                ? labels[check.vercel.status].text + " · " + formatTime(check.vercel.checkedAt)
                : "Not yet verified"}
            </p>
          </CastodiaCard>
        ))}
      </div>
      <a href="https://github.com/Castodia-LTD/Castodia/actions/workflows/supabase-health.yml" target="_blank" rel="noreferrer" className="text-sm font-semibold text-blue-700 hover:underline">
        View GitHub monitoring history
      </a>
    </CastodiaSection>
  );
}
