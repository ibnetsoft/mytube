# DB polling and repeated failure reductions — 2026-12-23

Authorized scope: optimize chat DB reads, idle worker and asset discovery, repeated
failed observations; build on physical C:, deploy production, change Seoul air to
Small 2GB, and delete the old Mumbai pica after target and retained backup checks.
The user explicitly confirmed Small 2GB after the conflicting size instruction.

Changes:

- Every chat request write atomically rotates a private poll revision, including
  same-timestamp edits. Polling reads owner-filtered revision heads and hydrates
  changed rows into a bounded per-instance cache. Original complete result data,
  microsecond timestamps, version actions, edited replies and fresh delivery links
  remain part of the existing snapshot contract. Cold instances still hydrate.
- TTS and title translation observations stop after 401 until the authentication
  scope changes. Visibility changes and React rerenders cannot restart a denied
  scope. Durable jobs are not cancelled.
- Idle unified claims back off from 5 to at most 15 seconds; active/pending work,
  recovery, heartbeat, cancellation and explicit resume retain their fast paths.
  AE discovery reads IDs before rechecking eligibility and fetching one full row;
  the existing submitted-project, ownership and updated_at CAS protections remain.
- The SNS watch used the original database credential as its encryption fallback.
  The migrated envelope could not be read with the new database credential. The
  known original key successfully read the preserved record; it is configured as
  a separate sensitive production SOCIAL_PUBLISH_ENCRYPTION_KEY, independent of
  the database connection. Unreadable watches no longer block healthy owners;
  transient discovery failures keep their cursor and retry with bounded backoff.

Validation: physical C: Next production build; matching C: dependency lockfile;
72 relevant Node tests; local PostgreSQL-compatible revision/rollback/privilege
test; actual merged runtime code 46 Python tests and root worker code 36 tests,
with external networking blocked. Runtime edits outside this patch are retained.
The additive database change verified 116 unique non-null revision values.

Rollout receipts, source hashes, protected backups and operational readback live in
`C:/Users/kimse/.codex/tmp/supabase-seoul-prep-20261221/cost23/`.
This source record does not itself establish final deployment/deletion status.
Actual billing savings require comparable usage windows after the rollout.
