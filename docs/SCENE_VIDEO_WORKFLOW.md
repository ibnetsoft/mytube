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
