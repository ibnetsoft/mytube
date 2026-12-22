# Daily zodiac image and background-music video

User scope: daily 06:00 Asia/Seoul, platform selection deferred, gentle music,
1080×1920, two columns by six rows, tiny animals and longer Korean fortune copy.
The feature lives only under Settings → 띠별 운세 · 매일 게시. It does not modify
STD projects, scripts, recordings, existing social settings, or render jobs.

## Production path

- `dailyFortuneContract` is browser-safe; `dailyFortune` validates configuration,
  dates and timezones and creates twelve original general-advice paragraphs from
  editorial banks. This is general zodiac entertainment, not a personal birth
  chart. Each owner/date has stable content; recent full paragraphs are excluded.
- `dailyFortuneMedia` typesets Noto Sans KR glyph paths, verifies every text cell,
  and composes the reviewed original animal atlas at 48px per icon. It creates a
  PNG and H264/AAC MP4, with a quiet original pad/bell score or silence. There is
  no paid model, voice, or music API request. Existing music/audio is not reused.
- `dailyFortuneService` saves encrypted owner-scoped configuration and jobs through
  the existing `SocialStore`. Stored media has owner/job-scoped paths, SHA256 and
  GCS generation checks. A private authenticated endpoint serves previews/files.
- Vercel Cron calls `/api/cron/daily-fortune` every minute with `CRON_SECRET`.
  Indexed due pointers prepare files ten minutes before local scheduled time;
  provider mutations are fenced until the due time. The next local day is queued
  durably before retiring today's pointer. Missing DST hours are skipped. Late
  work older than one hour is not published and enabling does not backfill.
- A stable owner/date scheduled-job ID and CAS lease handle duplicate cron runs.
  Configuration/account revisions are checked again before each external write.
  Accepted remote IDs are retained for readback; an ambiguous write stops retries
  instead of creating a duplicate. Temporary accepted-ID read errors have bounded
  retries. One failed channel does not prevent other channels from proceeding.
- YouTube Shorts and Instagram Reels use the existing video transport. Threads
  can use video with music or the image. Completion requires actual account-bound
  remote readback. TikTok requires per-post consent; Naver Blog and Tistory use
  manual files and are not advertised as automatic in this feature.

`enabled: true, channels: []` means daily file generation only. No external post
is made until the owner selects connected channels. Saving settings creates a new
revision; it never reposts an already allocated daily job. Changes made after that
day's preparation can cancel that day's old job; they take full effect on the next
day. Preview jobs never post, even when the profile has enabled channels.

## Validation

From `auth-web`:

```
node --test tests/daily-fortune.cjs tests/social-publishing.cjs
node --test tests/daily-fortune-media.cjs
```

The real MP4 test requires `FFMPEG_PATH`; it otherwise explicitly skips that case.
It verifies both music and silence modes by fully decoding H264/AAC and measuring
decoded audio samples. Layout tests verify dimensions, all twelve sign positions,
text preservation and glyph bounds. The content test covers 365 dates. Scheduling
and provider tests use isolated memory stores and mock transports; they are not
evidence of actual external publication.

Runtime evidence and production QA are kept privately under
`.runtime/daily-fortune/` and `output/daily-fortune-qa/`. Deployment, authenticated
web playback, saved owner settings, scheduled execution and platform publication
are distinct evidence states. A local file or a mock passing test does not prove
that a platform post exists. Channels remain deliberately unselected for this
user until their further instruction.

## Owner-requested private verification and connection recovery (2026-12-22)

`POST /api/std/daily-fortune/private-test` creates a separate `private_test` job
from an already completed owner preview. It pins the actual YouTube ID, handle,
account/app versions, original media hash/generation and profile version, always
sets private, and deduplicates by owner/source/video/channel. It reuses immutable
preview media and existing transport readback; preview generation never publishes.
Accepted remote IDs are retained and uncertain creates are never replayed.

Unreadable legacy YouTube connection records no longer hide all channel settings.
The reconnect preparation endpoint requires the current owner-scoped snapshot,
archives each exact unreadable original before CAS replacement, prepares the
official managed app, revokes the unreadable local account and defaults the
unreadable posting settings to disabled/private. It never recovers a grant or
tries alternate encryption keys. Fresh user OAuth consent is still required.
Unrelated projects, recordings, other channel connections and old posting jobs
remain unchanged. Unreadable old history is retained and excluded from executable
status results, rather than relabelled as a successful post.
