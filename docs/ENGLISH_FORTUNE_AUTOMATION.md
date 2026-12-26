# English tarot and horoscope automation

Confirmed in the dedicated fortune conversation: two separate daily videos for
`@ksocks-d3z`, English, 20:00 Asia/Seoul, public, 1080×1920, 30 seconds,
gentle BGM at .18, no narration. Tarot offers three choices, holds the original
card-back screen for five seconds, then reveals three readings. Horoscope keeps
Aries through Pisces in two columns and six rows. Both save PNG and MP4.

The existing Korean daily fortune and its first YouTube grant remain separate.
`EnglishFortuneStore` maps only the new English profiles/jobs/queue/schedule and
second OAuth grant. The two English editions share that second grant, but have
different source IDs, profiles, histories, schedule pointers and job identities.
No legacy account migration, original-project edits or additional paid AI/voice/
music service is used. The existing original AIR background score is reused.

## Execution

- Settings → 영어 타로·별자리 uses the authenticated
  `/api/std/daily-english-fortune/*` route. Its `edition` is a strict allowlist.
- OAuth uses the existing registered Google callback with a separate `fortune_en`
  state marker, the existing one-use state/nonce/expiry/origin/app-revision checks,
  and the requested handle pinned into the pending request. A different selected
  handle is rejected before its grant can replace the English connection.
- Connecting does not enable publishing. Each edition must save its schedule
  against the current configuration/account revision and actual identity.
- The original Vercel minute cron also scans bounded English pointers. Empty
  scans do not load rendering/OAuth engines. Failures in one edition do not stop
  inspection of the other edition or Korean work. No Codex/cloud duplicate daily
  automation is added.
- The existing processing lease, CAS writes, no-early-transmission fence,
  cancellation/version/account checks, immutable source verification, stable
  private-test identity, uncertain-create stop and provider readback are reused.
- Preview creation never publishes. Completed media and a saved schedule are not
  evidence that a YouTube post exists. Remote IDs/privacy/channel/processing must
  be checked separately.
- The English-only `publish-now` action accepts a completed same-day preview,
  explicit public confirmation and fresh channel/account/app/profile revisions.
  It pins the actual API identity to `@ksocks-d3z`, retains the immutable preview,
  reuses the normal lease/fence/readback publisher and shares that edition's daily
  publication ID. A completed immediate upload therefore satisfies that day's
  later schedule. It does not enable a recurring schedule by itself.
- Authenticated English state exposes only bounded, owner-scoped OAuth request
  times/expiry/used flags and a safe callback reason receipt. Nonces, authorization
  codes and credentials are excluded. Original grants and security checks remain
  unchanged; an expired approval is restarted through the normal Google flow.

## Validation and artifact locations

From `auth-web`, run `node --test tests/english-fortune.cjs` and the existing
daily-fortune/social-publishing/cron tests. Real media tests additionally require
an explicit absolute `ENGLISH_FORTUNE_QA_DIR` and `FFMPEG_PATH`.

Set process TEMP/TMP to a unique G: task directory before media tests. Test output
and evidence for this task reside under
`G:/AIRStudio/WorkData/TestOutputs/english-fortune-01a29d24`; the separate build
copy and downloaded missing build dependency reside under
`G:/AIRStudio/WorkData/Temp/CodexPrep/english-fortune-01a29d24`.

The English copy is original reflective entertainment from editorial banks, not
a calculated natal chart, astronomical ephemeris or factual personal prediction.
Card motifs are original geometric illustrations, not commercial deck artwork.
Pixel review, media decode/audio-track checks, browser playback, deployment,
Google consent, enabled schedules and actual uploads are separate evidence states.
