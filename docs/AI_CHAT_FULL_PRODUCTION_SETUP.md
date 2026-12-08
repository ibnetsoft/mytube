# Chat full production settings

The user-web chat offers **전체 제작** beside its existing script/image actions.
Saving settings is separate from explicitly starting a production run.

1. Enter a production request, open 전체 제작, and review all effective script,
   country/era/language, image/direction/layer/state and additional settings.
2. Select voice audition/confirmation strategy and optional casting preferences.
3. Choose final video only or YouTube delivery, target channel and visibility.
4. Review the complete settings and permitted stages. Explicit confirmation is
   required; public publishing requires an additional explicit confirmation.
5. Save an immutable, owner-scoped `ai_chat_full_production_settings/v1` record.
   Saved plans can be reopened after reload and copied to a new settings record.
6. Open the saved plan, press 제작 시작, review its effective settings and current
   automatic scope, then explicitly press 이 설정으로 제작 시작.

`/api/std/ai-chat/production-plans` uses the existing authenticated user/authorized
impersonation path. GET returns up to ten owned plans and public channel labels;
POST validates and canonicalizes all fields and derives the exact stage scope.
An identical UUID retry returns the existing record. Changed input or a UUID
owned by another account is rejected. No OAuth credentials reach the browser.

`std_ai_chat_production_plans` is RLS-enabled with browser roles denied. The server
role has SELECT/INSERT only. Settings records have the sole `setup_confirmed`
status. Saving returns `started: false`; it starts neither production nor an upload.

## Durable run coordinator

`std_ai_chat_production_runs` binds one run to the exact saved settings SHA. It
allows one active run per owner. `std_ai_chat_production_steps` binds each script
or scene image to one ordinary chat request. Both tables and all coordinator RPCs
are server-only, RLS-enabled and unavailable to browser database roles.

The automatic scope is **script → web project registration → every scene image
→ image registration**. Existing local script/image consumers perform generation;
the web coordinator never substitutes an API model or runs a shell command. Existing
chat request cards provide the actual output, while the run card shows the current
stage, registered scene count and project/editor link.

The coordinator verifies source request/SHA linkage, actual script-worker delivery,
stored-image bytes/SHA and the pre-generation web scene revision through existing
delivery functions. It never replaces a user's selected image or changed scene by
passing `replace: true`. Edit conflicts wait for explicit resolution; completed
children are reused on recovery rather than generated again.

Starting the same plan is idempotent. Dispatch and cancellation share a locked run
row; leases fence stale coordinators. Cancel stops future dispatch immediately and
waits for the child execution to acknowledge termination. Retrying a failed stage
retains the request UUID and increments its attempt. Resuming a cancelled child
requires either an unclaimed queued cancellation or an actual stopped-execution
receipt. It cannot requeue `cancel_pending`. Completed stages and artifacts remain.

The authenticated chat can advance its own run while visible. A CRON_SECRET-guarded
Vercel cron (`/api/cron/ai-chat-production`, every minute) continues with the browser
closed. Each bounded batch advances at most eight boundaries, with a 40-second
budget and a 120-second lease. Waiting child jobs back off for ten seconds; lost
coordinator leases expire safely without duplicating a child request.

After the image stage, the run remains `waiting_input` at **voice** and truthfully
states that voice comparison/production is the next integration. It is never
reported as final video or upload completion. The later implementation must connect
actual voice auditions/selection, finalized timing, postproduction, frozen rendering
and idempotent upload receipts. A saved channel/public target is not a publishing
entitlement; verify channel permissions and credentials before executing those
stages. Keep manual script creation and approved source/audio preservation.

Verification: `node auth-web/tests/std-ai-chat-full-production.cjs` (run from
`auth-web/` as `node tests/std-ai-chat-full-production.cjs`) exercises the real
API/database and browser confirmation/reload/Thai UI without enqueuing production.
`STD_CHAT_SETUP_BASE=https://studio.airing.work` selects the deployed settings check using
the existing integration-test project's owner. Tests create only SETUP-TEST
settings and write an exact-ID cleanup SQL file under ignored `.codex-temp/`.

`node tests/std-ai-chat-production-runs.cjs` exercises stage transitions with
explicit fixture outputs. `supabase/tests/std_ai_chat_production_runs.sql` tests
real queue/lease/cancel/retry invariants inside a rolled-back transaction.
`node tests/std-ai-chat-production-runs-live.cjs` checks local browser → API → real
DB queue wiring with an isolated test owner paired only to a stopped synthetic
worker. It tests queued cancellation/retry, not actual process termination or media
generation, and writes exact-owner cleanup SQL. No new creative production is
authorized by running these implementation checks.
