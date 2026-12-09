# AIR Studio unified execution server

User scope, 2026-12-10: many users send commands from their own web chat. One
always-running workstation server hosts script/image/chat execution, submitted
After Effects work and the existing AIR Motion native engine. Delivery belongs
only to the authenticated requester. This replaces per-computer chat-worker
selection; it does not revive the retired Windows application or change publishing.

## Execution contract

`requireStdUser` supplies the owner. `std_execution_server_pair` attaches that owner
to a healthy enabled server; a live legacy execution is never moved. Old workers
remain the fallback until the additive migration AND a healthy server are present.
The web chat shows one connected server instead of separate script/integrated chips.

Every five seconds, the server claims eligible FIFO requests with an atomic
server-row lock. Default chat admission: four active requests, one per owner,
two script, two generation, two chat, two file operations. These are resource
ceilings, not a promise that four expensive renders fit in GPU memory. A busy
resource does not block an eligible request from a different user. Project writes
are serialized; conflicting directions retain existing revision checks.

Each request gets a Python process, named Windows Job Object, immutable owner,
request UUID, attempt UUID, lease, log and private owner-hashed working directory.
There is no shared `current_user`, executor, working directory change or resumed
CLI conversation across users. Existing generation/delivery paths retain source,
ownership, cancellation, revision, SHA/file and selected-media checks. The server
compares remote owner/attempt/completion before showing local completion.

AE is exclusive. AE and native AIR Motion share an OS GPU lock. Scene preparation
and registration run outside that lock. An exact source-bound mouth recipe with
a ready shared runtime uses a non-Adobe patch path. Unclassified interactive
scene programs conservatively take the AE/GPU slot. The parent hosts the existing
submitted AE supervisor; its pinned operational source and reusable assets stay
intact. Optional native AIR Motion uses `render_air_motion`, its existing plan,
source/PCM, lease, upload and deployment gates. It is never substituted with AE
or a fake render, and this integration does not enable a disabled Motion gate.

The heavy engine lanes are separately displayed; the four-request chat limit is
in addition to their resource-locked engine work. Native lease renewal starts
before waiting for the GPU. Pause drains current work and suspends new claims.
Stop never force-kills unrelated/shared Adobe applications or ignores save dialogs.

This is application-level ownership and execution separation, **not an OS tenant
sandbox**. Arbitrary untrusted remote shell execution is not exposed. Any later
public arbitrary-code hosting needs separately restricted identities/tool brokers.
Flow browser automation still needs its authorized isolated browser/session adapter;
this server does not manufacture a browser login or treat a handoff as generated media.

## Fast repair and truthful status

Use the installed shared `.runtime/scene-repair` environment; do not install
packages, reconstruct registration code or download unchanged source per scene.
Source cache is owner-scoped and SHA checked; recipes must match the exact
project/scene/source video/audio/story. Current/neighbor source preparation is
bounded. The trusted finish helper registers the verified file and selected scene.

Windows sandbox setup has a 45-second limit in this server (legacy standalone
behavior is unchanged). Total request budgets: chat/file 300s, scene/image 900s,
script 1200s, Motion chat task 1800s. These are interruption limits, **not delivery
SLAs**. Paid generation is never blindly repeated on timeout. Current work gets
cooperative cancellation, then owned-process cleanup; open apps are preserved and
uncertain termination blocks that execution/resource pending reconciliation.

SQLite WAL keeps commands, stages, timings, PIDs and immutable bindings through a
restart. Named process-tree inspection distinguishes a running request from an
expired heartbeat. Verified stopped work is reconciled with its owner's web state;
unknown work is not duplicated. Engine crashes back off and stop after three
failures; a crash during active rendering requires termination reconciliation.

`http://127.0.0.1:3005/` shows queued order, commands, user hashes, actual execution
stages, elapsed time, PID, errors, engine status and real progress signals separately
from connectivity. It is loopback-only, Host/Origin checked, token protected, with
no arbitrary-command API or exposed media/credential endpoint. User-facing results
remain on their own authenticated web routes.

## Install and operation

From a tested source checkout:

```powershell
./tools/install_unified_server.ps1 -WorkspaceRoot "C:\Projects\에어스튜디오\LongformGenerator" -Start
```

Default is offline; no operational credentials or queues are used automatically.
After verifying the target DB, migration, configuration and idle legacy workers:

```powershell
./tools/install_unified_server.ps1 `
  -WorkspaceRoot "C:\Projects\에어스튜디오\LongformGenerator" `
  -EnvFile "C:\Projects\에어스튜디오\LongformGenerator\.env" `
  -Connect -AcceptUsers -LegacyAE -ScriptServices -AutoStart -Start
```

`-ScriptServices` hosts the existing script/translation/preparation API on loopback
3003 with its established operational identity, guidance and recovery locks. Its
old cloud-chat consumer is disabled in that process; chat production is dispatched
only by the parent. This preserves older advanced web workflows without a second
program to start. Existing service-specific queues retain their own bounds.

Only enable `-AirMotion` when the existing native gate/runtime/central credentials
are ready. The launcher is `%LOCALAPPDATA%\AIRStudio\Server\AIRStudioServer.exe`.
Start Menu contains the program and status-page shortcut. A per-user logon task
runs without Codex Desktop open. Python, authenticated Codex CLI and licensed
engines remain installed prerequisites. No SYSTEM/session-0 Adobe execution.

The versioned code checkout and operational workspace are distinct. Runtime
script/AE commands preserve the operational workspace/guidance/release pin; new
server code and registration libraries use the tested checkout. Logs and identity
live in the install directory, never in credentials or generated Git artifacts.

Cutover: verify zero live chat and heavy tasks; request graceful old supervisor
stop; wait for actual exit; start the new server/AE lane. Never run duplicate
legacy chat consumers: hosted legacy lanes set `AIR_UNIFIED_NO_CHAT=1`.
Rollback: drain this server first; disable its accepting/registry entry; restore
the saved owner pairings; restart the previous supervisor after verifying exit.
Preserve logs, assets, source, audio and previous selected media. Do not drop the
additive tables to roll back a worker executable.

## Validation scope

`tests/test_unified_server.py` runs real technical child-process overlap, resource
locks, immutable owner/attempt checks, restart behavior and loopback API rejection.
`tests/unified_server_sql.mjs` executes the actual migration/functions in an isolated
PGlite Postgres with queue/lease/owner/capacity/cancel/privilege assertions. Its scene
table is only a trigger dependency, not a substitute media production result.
Install its test-only dependency with
`npm install --prefix .qa-runtime @electric-sql/pglite`.

`tests/unified_server_web.cjs` checks owner-derived web pairing/legacy fallback and
the actual offline console in headless Chrome. Existing chat/direct-dispatch,
production, version and supervisor regressions must pass, plus web typecheck/build.
No generated voices/MP4, production media QA or per-scene time guarantee follows
from these infrastructure tests. The previously blocked isolated full-production
QA stays separate; YouTube publishing is not part of this work.
