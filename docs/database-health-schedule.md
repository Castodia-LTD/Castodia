# Independent database health schedule

Vercel Schedules (public beta) invokes a private function every six hours at 02:47, 08:47, 14:47 and 20:47 UTC. GitHub Actions retains its separate schedule at 00:17, 06:17, 12:17 and 18:17 UTC. No browser or ChatGPT session is needed.

Before production rollout:
- Verify Vercel Schedules beta is enabled and supported for the team's existing plan. Do not upgrade or add a paid plan for this feature.
- In production-only server environment variables, set CASTODIA_HEALTH_PRODUCTION_PUBLISHABLE_KEY and CASTODIA_HEALTH_STAGING_PUBLISHABLE_KEY to their respective Supabase publishable keys (never secret or service-role keys).
- Provision a dedicated private Vercel Blob store for the monitoring snapshot under the included allowance; connect it to the app in production only with the prefix CASTODIA_HEALTH and no persistent read/write token. The Blob SDK uses CASTODIA_HEALTH_STORE_ID and Vercel's short-lived OIDC identity. Do not reuse a store holding customer files. The snapshot consists of environment, result and UTC timestamp only. It overwrites a single small object.
- Deploy and confirm the schedule is registered in the production environment. Disable the preview schedule if registered; the handler also refuses preview/development execution.
- Verify unauthenticated public requests cannot invoke the private function. Use Vercel's on-demand execution, confirm both checks and the snapshot on the authorised Core landing page, then verify a subsequent automatic run. Keep the GitHub and temporary fallback schedules until an actual automatic run is confirmed.

The probe is HEAD on organisation_modules with limit=0, no count, no response body, no privileged key and no RLS changes. A failing probe is recorded before a failed job is reported. If storage fails, the old snapshot becomes overdue rather than showing an invented result. GitHub remains independent.

This is a connectivity check, not a full assessment of app availability or a guarantee against Supabase inactivity pausing. Core access still requires working production authentication; during a full database outage use Vercel and GitHub independently.
