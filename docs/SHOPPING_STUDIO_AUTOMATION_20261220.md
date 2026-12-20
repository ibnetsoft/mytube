# Shopping Shorts Studio — 2026-12-20

User scope: URL, audience, selling points, video format/look and length in one
shopping form; one explicit Start through private final MP4. No paid voice
quality review. Preserve existing longform creation and finalized projects.

## User flow

`/std?tab=topic_submissions` → 영상 모드 `쇼핑 쇼츠`.
The portrait preview is explicitly a composition placeholder. The form shows
effective Korean/Korea/modern, target seconds, 9:16 1080×1920, fixed camera/short
motion, no parallax/PSD/music/upload/paid review above the Start button.
Optional advanced controls retain the common model/template/background library.
New narration uses the existing Liam narrator preset and approximately .17s
actual spoken gaps via the existing TTS clock binding.

After Start: source analysis and five independently reviewed planning steps →
owned project registration → native images → actual narration/subtitles → selected
Flow clips and editable portrait cover → atomic submission → existing portrait
renderer → stored MP4/source/audio validation → owner-only playback/download.
The active browser does not need to remain open. Failures expose their actual
stage; completed sources survive bounded recovery and explicit retry.

## Implementation boundaries

- `shopping_video_settings/v1` is the explicit opt-in; generic longform/manual
  topic submissions, script settings and audition workflows retain their paths.
- Existing plans/runs/steps, source-bound script/image dispatch, TTS jobs and
  remote render queue provide durable identities. A repeated Start with the same
  ID/settings resumes that run; changed settings cannot overwrite its plan.
- Audience, desired selling points and look are creative constraints. They do
  not become product facts. The public fetch retains DNS pinning, redirect,
  scheme, address, size and timeout guards. Actual attached source photographs
  require role/variant/color-bound pixel evidence before apparel handoff.
- All five planning steps retain independent reviews and bounded repair. No
  forged per-stage user approval or claim of completed footage is introduced.
- Native image generation has its existing event/SHA witness. Shopping images
  additionally retain the original and a separate deterministic contain receipt
  when normalized to 1080×1920; no source edge is cropped. Native and framed
  hashes are distinct evidence.
- Apparel continues the shared source-bound face/product protection. Selected
  video generation has at most two automatic retries per recovery window.
- Voice lock explicitly records `recording_file_and_clock_checks`,
  `perceptual_review:not_performed`, `paid_voice_review:false`. It never calls
  paid audio review or records user listening approval.
- Cover saves separate actual PNG background/final assets plus editable text.
  Korean font tracing includes the production coordinator function.
- Submission freezes only the new shopping project under its run lease and
  exact project revision. It sets the normal submitted-render ownership state,
  not a bypass of the renderer's submission guard. A queue trigger fences both
  insertion and rendering claims against cancellation and source/voice mismatch.
- Final adoption checks owner, current run/lease, exact project revision,
  completed queue linkage, stored MP4 dimensions/audio track/duration/SHA and
  selected voice. Only that verified asset can complete the run. Notes remain
  visible beside the owner-only result. Publishing/upload are separate actions.

## Runtime adoption

The operational server is sourced from
`G:/AIRStudio/Projects/LongformGenerator/_dev/unified-worker-server`, distinct
from the user's older C: checkout. Its fresh per-request entry has a small local
shopping bridge, bound by `output/shopping-automation-runtime.json` to
`C:/Projects/air-shopping-asset-library`. Only explicit shopping script/image
requests route to this source. Normal requests do not perform a shopping lookup.
No existing longform render worker was restarted. The stopped existing execution
server was resumed with its existing configuration; owner pairing read back
ready. Existing apparel video and portrait render workers remain in place.

Four additive migrations contain service-role-only RPCs and the opt-in render
trigger. No existing project payload was migrated.

## Evidence and limits

- Web regression suite: **58 passed** (new form/settings, duplicate click/stable
  retry ID, actual PNG/MP4 fixture finish, legacy Shorts, longform, Flow policy,
  output formats, source protection and cover/editor behavior).
- Python suite: **100 passed** (source evidence, all five reviews/repair/resume,
  native image/source checks, portrait framing and normal-request exclusion).
- Durable generic production state-machine fixture passed.
- Production DB tests execute newly inserted disposable fixtures in one
  rolled-back transaction under service_role: owner/hash/idempotency, lease,
  exact revision, no paid/listening approval, atomic submission, cancelled claim
  and adoption rejection, final registration and nonshopping exclusion.
  `tests/integration/shopping_studio_boundaries.sql` requires the operator's
  existing QA profile UUID through `air.qa_user_id`.
- `tests/fixtures/shopping-container.mp4` is an 18KB synthetic navy/tone container
  fixture, not generated shopping content. Its real MP4 and separately rendered
  portrait PNG files exercise byte checks without generation providers.
- A disposable `.example.invalid` owner/API fixture verified plan/run creation,
  source dispatch and the fresh shopping runtime bridge. Its intentionally
  unavailable `shop.example.com` source failed at page collection before model
  generation; the fixture run was cancelled and retained as a separate audit.
  This exposed a generic error label, now replaced by the source-bound child
  error event. No real-product script/project was generated in this feature QA.
  New shopping starts now also check that a real owned profile exists before
  saving the plan or calling generation; project registration needs that profile.
  These checks do not claim a newly generated real-product video, actual voice listening,
  perceptual final-film approval, or delivery of new media to #3456/#3448.
- Product pages requiring authentication or unavailable necessary product views
  produce a recoverable source error; missing product details are not invented.

## Release observations

`npm run build` passed. Commit `1ccc5923` deployed to production as
`dpl_8rNLM41r18nrNq78FdzfonUNNkKX`, READY, with `studio.airing.work` assigned.
Authenticated local HTTP checks returned 401 for an invalid session, 200 for
the owner's list and 400 for an unconfirmed start, without a real-product run.
The follow-up commits add the profile/source-error guards and this audit.

The signed-in operational AIR page was read through native Chrome accessibility;
its visible build was `1ccc5923` and existing #3456 completion indicators remained.
The Chrome connector reported the separate Scrnli screenshot-editor extension
page. Native tab activation reached AIR, but a Windows Node.js network-permission
dialog (`PickerHost.exe`) covered input. The owned local QA Node server was
stopped; no security setting/permission was accepted or changed. The dialog
remained, so live shopping-mode switching/visual layout inspection must not be
reported as completed. Component/layout tests and build evidence are separate
from this remaining interactive verification.
