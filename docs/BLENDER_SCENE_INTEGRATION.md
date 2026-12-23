# Blender scene production

The STD image/video workspace offers **블렌더 · 제품 소개와 설명 그래픽 제작**.
This first version renders product-photo cards and numeric bar charts with a
fixed camera or a small push-in. It preserves the uploaded photograph, supplied
numbers and exact recorded scene clock. Maximum 15 seconds, 24 fps, 1280×720 or
720×1280. Blender saves an editable `scene.blend` alongside each render attempt.

## Execution

The owner-authenticated `blender-scene` project endpoint freezes the current
scene/project versions, source SHA, narration/subtitle identity and settings in
`std_blender_scene_jobs`. The separate Blender worker claims with a short renewed
lease. Each lease has its own output directory. Cancellation fences completion
and the worker stops only its own subprocess tree when the lease is lost.
Crash recovery reclaims an expired lease without using old frames.

The trusted Python program converts validated JSON into a Blender scene. User
and model text is never executed as Python, C++ or a shell command. FFmpeg encodes
silent MP4 and fully decodes it, verifying the exact frame count. The worker then
uploads and downloads the result to verify its storage SHA. Completion registers
an `other` candidate; it is excluded from normal final-video selection.

The browser verifies the downloaded bytes, requires completed playback and a
review checkbox, then applies the SHA-bound candidate. The database atomically
checks ownership, versions and candidate identity, preserves the old video in
scene history, and selects only that scene. Script, narration, subtitles and
unrelated scene settings are not rewritten. The shared final-media resolver
honors this explicitly selected, reviewed Blender clip.

## Astra 6.3

The optional director uses exactly `gpt-6.3-astra` through the existing Codex
installation. It can select supplied fact indices and an accent color; it cannot
invent product facts, change chart values or execute generated programs.

The npm CLI 0.162.1 returned `model_not_in_accessible_catalog`. The same account
successfully ran the exact model with the bundled Codex CLI 0.179.0. The Windows
launcher finds the installed app runtime before the npm shim. For an explicit
native CLI path set `AIR_BLENDER_CODEX_PATH`. Global Codex settings are unchanged.

The idle worker probes the model with a small synthetic prompt on first use,
after a runtime path change or after seven days without a verified response.
Successful director jobs refresh the check. A failed check or director call
disables the capability and the worker retries checks at most hourly while idle.
The manual check is `python worker/blender_scene_worker.py --check-director`.
The live worker reports capability every 20 seconds. Explicit Astra jobs
require a valid direction and cannot silently use the default template.
The template-only option remains independent.

## Local worker

Use Blender 4.5 LTS. `AIR_BLENDER_PATH` overrides discovery. This machine uses the
official Blender 4.5.9 Windows archive on D:, verified against Blender's published
SHA-256: `41da973b9bf95bb312cbeff4d1982feb13259b43c821686b9bafea4dfe5477cf`.

Set `AIR_WORKER_ENV_FILE` to the existing private worker environment, then run
`tools/start_blender_scene.ps1`. It starts a hidden, singleton worker and preserves
other workers. `AIR_BLENDER_WORK_DIR` defaults to `D:/AIRTools/blender-jobs` on
Windows; `AIR_BLENDER_FONT` can select the font. Logs and render artifacts stay
outside the repository. The dedicated worker must remain running on the computer
for queued production; this is not a Vercel GPU process or an OS startup service.

## Verification

- Integration refreshed on production main `64fe8b20` to retain the feature across deployments.
- TypeScript, ESLint, production Next build and relevant Node/Python tests.
- Actual horizontal chart and vertical product renders, 48 frames each; full MP4
  decode, original image SHA preservation and `.blend` output verified.
- Browser fixture: offline/model-unavailable controls, request, actual MP4
  playback, byte verification, review/apply, desktop/mobile layout.
- Database tests: private table/function grants, unavailable model claims,
  cancelled leases, malformed receipts, owner checks, stale inputs and atomic
  selection preserving narration and history.
- Separate production queue fixture under `blender-smoke@air-studio.invalid`:
  synthetic product image and actual silent WAV, no TTS or paid video provider.
  Real claim → Blender → GCS roundtrip → candidate registration → reviewed fixture
  application and final-media selection were verified. The silent WAV SHA stayed
  unchanged. Actual stored candidate bytes were replayed in the browser fixture.
  Fixture browser/API assertions and production authenticated-user playback are
  distinct checks; existing customer projects were not used as test data.

For a separate director fixture, set an explicit unique `AIR_BLENDER_SMOKE_HOME`
under `G:/WorkData/TestOutputs` and run the smoke script with `--prepare --director`.
Use the same location for the browser playback test after reading the candidate.
The 2026-12-23 Astra fixture passed model selection, 48-frame render, storage
roundtrip, playback and reviewed application. No credentials belong in
those reports. The migration creates only the new private queue/worker tables and
their service-role RPCs; existing renderer policies remain unchanged.
