# Daily English Scripture for @ksocks-d3z

User instruction 2026-12-30 replaces the two English tarot/horoscope daily posts
with one daily English verse from Psalms or Proverbs, calm worship-style original
instrumental, public on @ksocks-d3z at 20:00 Asia/Seoul. Existing 30-second,
1080x1920, no-narration workflow and .18 music level are retained. Existing Korean
fortune, longform, approved audio and already published videos are preserved.

## Source and media

`scriptureCatalog.json` contains 1,043 complete single verses copied verbatim from
the official World English Bible Updated VPL archive. Its source URL, archive
SHA-256 and public-domain license URL are embedded. Source selection removes
duplicate text and selects short devotional readings, without rewriting a verse.
Psalms and Proverbs alternate; coprime index traversal plus recent-text exclusion
prevents repetition in a 365-day check. The reference and translation accompany
the quote in both artwork and video metadata.

`dailyScriptureArtwork.ts` typesets each full verse using actual font outlines,
checking every glyph bound. `dailyScriptureMusic.ts` supplies a new original calm
piano/pad accompaniment in AIR's established procedural composition workflow.
It does not reproduce a named CCM song or use a third-party recording. No new
paid music/voice/model API is used. Rendering reuses the existing H264/AAC path.

## Scope and cancellation

Scripture has disjoint settings, jobs, queue and schedule namespaces and reuses
only the authorized second YouTube grant. Its channel is pinned by fresh API
identity to UCWvTcj3YhGMbIOjmyyQWsLg / @ksocks-d3z. Settings are fixed to the
authorized time, timezone, public privacy, duration and accompaniment level.
The existing owner, revision, source-generation, CAS lease, no-early-send,
cancellation, uncertain-create stop and actual provider readback paths remain.

The operator first records an owner-hashed retirement marker, backs up and
CAS-removes that owner's two English schedule pointers, and confirms no current
daily job exists. Once deployed, the marker also makes old profiles effectively
disabled and fences uploads, previews and re-enabling of the old schedules.
Old profiles/history/grants are retained, not decrypted or rewritten locally.

A privileged, explicitly authorized transition producer can enqueue one scoped
`air_scripture_transition_queue_v1:<owner-hash>` request in the existing private
global-settings store, carrying a profile UUID rather than an email or credential.
The worker resolves that one profile and verifies its email hash against the key.
There is no public/API owner-impersonation endpoint.
The existing minute cron claims it with CAS, verifies owner hash and actual target
channel, saves both old profiles disabled through their normal encrypted stores,
then saves the Scripture profile and creates a non-publishing operational preview.
A disabled existing Scripture revision is never automatically re-enabled on retry.
The result is read back into `air_scripture_transition_v1:<owner-hash>`; it includes
settings, next slot, verified identity, preview status and owner-bound file metadata.
No Codex or cloud duplicate recurring automation is created.

## Explicit immediate public publication

An authenticated owner can separately confirm `publish-now` for today's completed
preview, pinned to profile/preview/account/app revisions and the fixed actual
YouTube identity. The preview remains non-publishing. A distinct `public_now` job
reuses its immutable files and the canonical daily publication identity, so an
immediate publication satisfies today's later scheduled slot without duplication.
The usual cancellation fences, leases, resumable upload and remote readback apply.
An explicitly authorized privileged producer can submit the same action using
`air_scripture_public_now_queue_v1:<owner-hash>:<day>` with a profile UUID and
reviewed preview/profile revisions. The existing cron resolves that owner and
verifies the actual channel before admission. The result receipt contains public
job status, verified provider fields and saved settings, never access tokens.

## Verification

Functional checks: daily-scripture, English/Korean fortune, social publishing and
cron tests. Actual media checks require SCRIPTURE_QA_DIR on G: and FFMPEG_PATH.
Every bundled verse must fit without deleting words. The actual 30s H264/AAC must
fully decode and have nonzero original accompaniment. Local tests/previews do
not prove operational adoption or a YouTube post; check the transition receipt,
live settings/worker pointers, stored file generation/hash and provider results.

Task preparation: G:/AIRStudio/WorkData/Temp/CodexPrep/daily-scripture-20261230.
QA and evidence: G:/AIRStudio/WorkData/TestOutputs/daily-scripture-20261230.
