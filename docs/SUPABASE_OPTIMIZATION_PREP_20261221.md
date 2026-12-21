# Supabase optimization preparation — 2026-12-21

Status: local preparation only. No deployment, worker restart, database write,
log policy change, or region migration was performed.

The production Vercel `mytube` deployment was checked through the connected
Vercel API: `dpl_FinCb44GsKzZNUdiHvXedJzLU3QQ`, READY, production, Git commit
`c96605739f3d0e92fd68a92e9a313d43538a5494`. This isolated branch is based on that
commit, rather than the older main checkout or an assumed deployment.

Branch/worktree: `codex/supabase-usage-prep-20261221` in
`C:/Projects/에어스튜디오/LongformGenerator/_dev/supabase-usage-prep-20261221`.

## Prepared changes

- `auth-web/components/StdAiChatWindow.tsx`: reuse the existing serial,
  visibility-aware polling utility. Hidden windows pause; visibility resumes a
  fresh read. Busy tasks and version actions retain a 2-second polling interval;
  idle conversations use 10 seconds. Failures use the utility's bounded backoff.
  Cleanup aborts the read, and account/scope changes reject stale responses.
  Explicit send/cancel/retry/version actions retain their immediate API path.
- `worker/scene_video_prompt_worker.py`: omit exact total counts on seven bounded
  discovery/lease/ownership/scene/run/priority reads whose totals are discarded.
  Filters, row limits, source versions, cancellation, lease tokens, atomic claims,
  and required representation-returning writes are preserved. The store's global
  default is unchanged so history/statistics callers keep their required totals.

An idle visible conversation makes approximately 80% fewer background state
reads by design (10s versus 2s, excluding response latency); this is not an
observed reduction in overall Supabase traffic, CPU, egress or cost.

Reviewable patch: `supabase-usage-prep.patch` in this worktree. Rebase/review
against the current production head before applying after the scheduled wake-up.
The actual running worker source path must be checked separately; changing this
worktree does not replace the running G: worker.

## Verification

- Python: 42 tests passed covering prompt queue behavior, ownership/source
  changes, lost claims, bounded retries, source hashes, persisted worker versions,
  ambiguous generation submissions and verified registration. The initial sparse
  checkout omitted `services`; adding that existing source directory resolved
  the test import failure.
- Existing web polling tests: 3 passed (serialization, visibility, resume,
  cleanup abort, failure backoff, idle interval and timeout).
- Existing scene command tests: 10 passed, including deduplication, stale scope,
  authorization, missing source and output verification.
- Three existing `std-ai-chat-command-bridge.cjs` tests fail at their mock import
  of `@/lib/stdAiChatLocale`. Their test file and target component `StdAiChat.tsx`
  are unchanged from the production baseline. Record this fixture limitation;
  do not claim the entire chat suite passed.
- `git diff --check` passed.
- Initial production build could not resolve `ipaddr.js`, `opentype.js`, and
  `@vercel/functions` from the shared local dependency directory. A separate
  `_validation/auth-web` source copy and lockfile install are used for recovery;
  shared dependencies are not modified. The exact lockfile installation succeeded
  (635 packages). The isolated copy then needed the existing relative `scripts`
  directory; after restoring it, the build stopped with `ENOSPC` on G: before
  completion. **Full production build is not verified.** The generated validation
  copy and this worktree's generated `.next` are cleaned up; preserve source,
  patch, tests and the `supabase-prep-build.log` failure receipt. Next validation
  must use a genuinely separate C: scratch location (C: had about 37.5 GB free),
  rather than C:/Projects which resolves to the constrained G: workspace.
  A deletion of a shared-dependency junction was rejected automatically; the
  safer isolated-copy approach kept the shared dependency directory intact.

## Scheduled follow-up and migration preparation

1. Compare these changes against the newest production deployment before use.
   Apply only after appropriate web build/runtime checks; do not replace other
   local work. Verify exact worker adoption and measure comparable request/error
   rates, DB API GB/hour and CPU time series before/after.
2. Find the host/job responsible for the observed `save_script_worker_job`
   revision conflicts. Keep advisory locks and optimistic concurrency. Treat
   conflicts separately from network outages; preserve both versions rather
   than blindly retrying or adopting the remote revision and overwriting it.
3. Prepare index candidates from EXPLAIN plans for the exact MIME/status/order
   queue predicates. No index or database configuration change was applied.
4. Seoul cutover must inventory DB schema/data/RLS/grants/functions/extensions,
   auth providers and callback URLs, Storage object bytes and existing URLs,
   scheduled jobs, Vercel environment bindings and every worker endpoint. Do not
   assume a database backup includes Storage object bytes.
5. Restore rehearsal, ownership/login checks, asset playback and job/version
   checks precede cutover. Plan a controlled write window and a rollback with
   post-cutover write reconciliation. Keep the old project until verification.
   Actual paid-project creation and migration are separate from this preparation.

The existing local automation remains the one follow-up; do not create a
duplicate. Its initial investigation record is at
`C:/Projects/에어스튜디오/LongformGenerator/docs/SUPABASE_USAGE_INVESTIGATION_20261221.md`.
