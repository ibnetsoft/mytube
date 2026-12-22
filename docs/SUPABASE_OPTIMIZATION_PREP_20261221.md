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
  completion. **This earlier G: failure is superseded by the successful C: build below.** The generated validation
  copy and this worktree's generated `.next` are cleaned up; preserve source,
  patch, tests and the `supabase-prep-build.log` failure receipt. The successful
  retry used a genuinely separate C: scratch location, rather than C:/Projects
  which resolves to the constrained G: workspace.
  A deletion of a shared-dependency junction was rejected automatically; the
  safer isolated-copy approach kept the shared dependency directory intact.

## Completed C: production build verification

User instruction: finish build verification now on C:, and perform operational
adoption only at the previously scheduled time.

- Verified source commit: `9a2d97c7760216b11bd0c4bcb455f4e0dd59b095`.
- Physical validation directory:
  `C:/Users/kimse/.codex/tmp/supabase-build-20261221-9a2d97c7`.
  Python resolved the path to C:, and Node realpath confirmed `C:\\`.
- Source was exported from that Git commit with `git archive`, including the
  existing relative `scripts` dependencies. App source, polling utility,
  package.json, package-lock.json and Next config hashes matched before/after.
- Lockfile installation on C: completed successfully. Cache and temporary
  directories were also explicitly placed on C:; shared G: dependencies were
  not modified.
- `next build` (Next.js 14.2.35) exited **0**. Compilation, TypeScript checking,
  page data collection, static page generation and build tracing completed.
  Lint remains skipped by the existing repository Next configuration; no type
  check bypass or validation-only Next configuration change was introduced.
- Build start/end: 2026-12-21 **18:22:04–18:24:17 Asia/Seoul**.
- Build ID: `zh0oJr8ssIL664kV52E3P`. `/std/ai-chat` was emitted successfully.
- The 13 polling/scene-command tests were rerun with C:'s installed dependencies
  and passed. This does not supersede the separately recorded three unrelated
  mock-fixture failures above or claim a real authenticated browser test.
- Machine-readable result, source hashes and artifact hashes:
  `docs/verification/supabase-usage-20261221/build-result.json` and
  `source-manifest.json`; original full log and generated app remain in the C:
  validation directory as `build.log` and `auth-web/.next`.

No deployment, live worker restart, DB migration or log-policy change was made.
The existing automation `e0c744d3-3226-412a-93e1-c767531f8748` was updated in
place with the user's operational-adoption authorization and these receipts;
its ACTIVE status, original creation time and seven-hour schedule were retained.
Operational adoption remains scheduled for **2026-12-22 00:49경 Asia/Seoul**.
At execution, compare the latest production head and worker source, preserve
concurrent changes, and reverify if application source differs from this build.

## Scheduled follow-up and migration preparation

### Additional Vercel optimization verified on C: (19:15 KST)

The user's later instruction to prepare TTS, title translation and duplicate-build
optimization is implemented in `e4880a4348d4565f84abc98fcf7f0ca0fc715498`, a
descendant of the earlier validated polling/count commit. The expanded C: build
passed at 19:15:58 KST and 37 relevant Node tests passed. See
`docs/VERCEL_COST_OPTIMIZATION_PREP_20261221.md` and
`docs/verification/vercel-optimization-20261221/` for the current source manifest,
build result and tests. These newer receipts cover the additional code; the
earlier C: build above remains evidence for its narrower commit. The reviewable
patch was regenerated for the combined changes. Adoption remains at the same
scheduled time and must preserve newer production changes.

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
