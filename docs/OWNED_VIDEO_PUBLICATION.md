# Explicit original longform publication

The user-approved 2027 new-year zodiac longform uses a separate privileged
`air_owned_video_publication_queue_v1:<owner-hash>:<stable-id>` request. This is
an immediate one-off final publication, not a new daily series or a conversion
of a preview into publishing. Existing fortune/Scripture schedules and projects
are not modified. There is no public queue-insertion or owner-impersonation API.

The worker resolves one profile UUID and checks its owner hash, the original
1920x1080 MP4's owner-scoped GCS path, generation/length/SHA and actual container,
explicit public/rights consent, actual OAuth channel ID/handle, and pinned
account/app revisions. The full approval brief is frozen in the encrypted
owner-scoped journal. A changed queue cancels new writes; uncertain creates stop
for reconciliation. CAS journal/queue leases preserve accepted session/video IDs
across cron calls. A byte-identical repeat reuses the stable publication identity.
The current bounded worker supports 180–3600s and at most 128MB.

It reuses the established SocialTransport resumable YouTube uploader, actual
provider processing/privacy/channel readback, and the existing daily-fortune
minute cron. An optional approved thumbnail is separately owner/hash/generation
verified before its upload; a thumbnail permission failure does not erase a
successful video publication. Raw result receipts expose safe delivery fields,
never tokens or upload-session URLs. No new paid generation API or scheduler is
introduced. Normal production store credentials remain server-side.

Task originals: G:/AIRStudio/WorkData/Productions/AnnouncerKim-NewYear2027-20261231.
Preparation: G:/AIRStudio/WorkData/Temp/CodexPrep/AnnouncerKim-NewYear2027-20261231.
QA: G:/AIRStudio/WorkData/TestOutputs/AnnouncerKim-NewYear2027-20261231.
Local render/tests and remote publication are distinct evidence states.

An explicit `thumbnail_only:true` recovery request must name the same already
completed, remotely verified video and carry its own stable thumbnail request ID.
It never creates or resumes a video upload. The completed video's journal and
approved file remain intact; a fresh grant for that same actual channel can be
pinned only for this new thumbnail action. The receipt captures the exact safe
YouTube error reason/message and eligibility/scope metadata, or successful image
response plus fresh video readback confirming title/description/privacy unchanged.
Duplicate recovery IDs do not send the image again. Channel verification and new
OAuth consent, when required by YouTube, remain the user's normal authorization
steps; the worker does not change access or bypass platform restrictions.
