# BIODANCE silent Shorts: authenticated web review

Project `8d59692a-6277-4eab-bb84-f369ece6fcfb`, final asset `e7ad7cd9-47d6-5e27-ae21-872684ca73cc`, cover `3bd9e5a6-2a4f-5f61-ad35-ae95144d28db`.

After the owner logged in, the actual production AIR web player played v1 from the opening frame to 17.4 seconds. Native Chrome UI showed the end scrubber at `17.399999618530273` and the play button returning. A second playback and actual fullscreen opening/application/time-guide/ending frames were reviewed. No interruption, blank transition or clipped main caption was observed. This is native UI evidence, not a DOM `ended`/`error` property assertion. The standalone authenticated cover endpoint displayed the full 1080×1920 PNG with the product name and lower copy intact.

The MP4 remains the reviewed local candidate v3, SHA256 `56ea77dbf7477561817cff46b1322ac981851577ed09e41daadbc53fe6fbb746`; first delivered web version is v1. There is no new media render, narration, music, original-audio edit, public post or market listing.

## Repairs

The cover existed and loaded, but the source-only editorial registration had omitted the canonical cover contract and dimensions, making saved status display pending. The common editorial delivery script now records `shorts-cover/v1`, 1080×1920. The current QA project was repaired with an owner/revision CAS after checking the selected actual assets. Its missing project content identity was restored only after every stored asset's birth script hash matched the unchanged project. Asset identities were not relabelled and progress/audio flags were not forged.

A completed, selected, reviewed caption-only shopping edit now satisfies the saved subtitle/speech step without generating TTS. Completion requires the actual uploaded final asset in the same project, selected revision/version, storage path, file SHA, matching strict script identity, zero-audio review, and valid screen-only timed captions. A `none` preference alone, an absent/stale/wrong-project final, pending review or an edit retaining source/excerpt audio does not qualify. The existing longform and narrated-project paths are unchanged. The render summary uses “나레이션 없음” for this explicit caption-only contract; page layout is unchanged.

## Validation and scope

`node scripts/test_caption_editorial_status.cjs` covers ready/missing/stale/foreign/review/audio/caption/identity cases plus longform, narrated output and pending cover regressions. TypeScript validation and the production build are required before deployment. Initial local build attempts hit cross-drive Next entry resolution and incomplete legacy G: dependencies; an isolated Next package under G: with references to existing complete dependencies avoids modifying either dependency installation.

Only the new QA project is repaired. Existing project revisions and protected recordings are checked separately against the retained 74-project/two-voice baseline. Production deployment and final served UI checks are recorded in `G:/WorkData/TestOutputs/amazon-biodance-20261223-01/WEB_REVIEW.json` and `QUALITY_NOTES.md` after verification. These status/registration fixes do not claim implementation of a generic URL-to-silent-video production pipeline.
