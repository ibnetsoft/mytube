# Scene video jobs

The active user web submits one `POST /api/std/projects/{projectId}/scene-video`
with creative instructions, optional existing prompt, source URL and video settings.
The dialog closes after the durable queue acknowledgement. `StdSceneVideoTasks`
polls independently of the dialog and shows completion/error notices at bottom right.
The refresh control beside panel composition calls `scene-refresh?scene=N`, fetches
only that scene's media and merges its visual projection without reloading the
project or replacing unsaved subtitles.

Jobs use `std_project_assets`, kind `scene_video_generation`, MIME
`application/vnd.air.scene-video-generation+json`. They freeze source bytes SHA,
scene revision, ownership, state attachment and content identity. The local prompt
worker consumes these jobs serially, using:

1. Local Codex CLI, actual attached artwork, no computer/file tools: write prompt.
2. Separate Codex CLI GUI stage with computer use: attach the same file to the
   signed-in Gemini desktop/web UI, submit once, download actual generated footage.
3. Decode and normalize the actual file at normal speed; strip audio, select the
   requested interval and contain-fit the requested canvas. Never stretch/loop a
   short output. Preserve the raw download and source.
4. Review actual full-resolution frames plus timestamped samples against the source.
   Uncertain anatomy/action/identity does not produce a ready clip.
5. Upload to `std-scene-video/{jobId}/clip.mp4`. The service-authenticated worker
   registration endpoint rechecks the lease, current owner/source/revision, actual
   GCS object and source-bound review, then registers a state clip or normal video.
6. Mark the job ready only after registration; the completion notice exposes the
   generated prompt and a one-scene refresh action.

Start/restart this computer's worker using `scripts/start_scene_video_prompt_worker.ps1`.
It is also started by the local console. Existing single-instance locking and
script-job priority apply. The GUI stage must have `computer_use`, apps and plugins
available; its native GUI stage targets the interactive host desktop, while the
prompt/review stages remain read-only. It disables shell tools and configured MCP transports. It does not use
Gemini private endpoints, export cookies, or purchase credits. Sign-in, quota and
manual UI requirements become visible errors. An intent receipt is persisted before
GUI submission; an interrupted/ambiguous request is never automatically submitted
again. Inspect its Gemini conversation before recovery.

If Gemini desktop reports a download without a saved file, recover the same
completed conversation in signed-in Chrome. Inspect Chrome's native Save As
dialog even if the browser download event times out; save to the job's absolute
target path and verify the recent-download completion. Do not generate again to
recover a download. Preserve the original attention receipt and record the actual
file hash before resuming the existing job.

Output review probes the trimmed file's actual duration and includes its final
decoded frame at full resolution. A five-second generation prompt can legitimately
produce a 4.61-second scene clip; the missing source tail is not a failed review.
Anatomy, identity and action checks still apply to the entire delivered interval.

This is a web feature and local production helper, not a Windows installer release.

## Multiple-scene requests

The subtitle/direction toolbar uses its existing scene checkboxes to open the batch
dialog (up to 50 distinct scenes). `GET scene-video-batch?scenes=...` is read-only:
it materializes the selected project projection once and resolves each reviewed
source. Shared direction (600 characters), per-scene direction (500), generation
length, aspect and camera are combined only after the user presses Request.
Missing or unavailable sources are excluded visibly, with individual errors.

Legacy stills require an actual-pixel, SHA-bound `scene_video_source_review`
receipt (or the equivalent scene review). Source preview, batch preparation,
request submission, panel editing, scene refresh and worker registration read
these receipt assets together with image assets. A generic historical `reviewed`
label is not approval; missing reviews must be completed against the actual source
pixels. Changed hashes and explicit exclusions remain blocked.

`POST scene-video-batch` persists an owner-scoped `scene_video_batch` receipt
(`application/vnd.air.scene-video-batch+json`, status `assigned`) with a client UUID,
input fingerprint and per-scene results. It creates normal source/revision-bound
generation jobs, reusing existing identical/active requests. Each successful job
is independent; a failed scene does not invalidate accepted neighbors. Reviewed
source hashes are frozen directly for batches; the existing worker verifies the
actual image bytes before prompt writing, and registration rechecks the source.
The worker continues to consume generation jobs serially; batch receipts are not
executable generation jobs. No generation is triggered by opening this dialog.

The existing scene-video polling endpoint returns five recent batches and their
linked jobs even when they fall outside the latest 100 standalone jobs. Bottom-right
progress shows per-scene outcomes, failed-only retry, cancellation and one-scene
refresh. The batch UI recovers after reload. An interrupted acceptance remains
distinct from successful generation and becomes check-required after six minutes;
manual retry preserves accepted jobs and rechecks current sources.

Cancellation clears the worker lease using a revision-conditional update. Queued
work cannot be claimed; already running external generation can finish, while its
subsequent registration is rejected. Existing clips and artwork are preserved.
UI/API tests use isolated fixtures and do not submit production generation jobs.
