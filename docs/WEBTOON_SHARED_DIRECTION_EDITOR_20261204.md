# Shared webtoon direction editor — 2026-12-04

User request: rename the Pacheon Muhon and Beyond the Boundary Zero category to `웹툰`, and expose the same directing editor, especially `컷 펼치기`, for both.

## Application

- Category18 renamed from `무협 웹툰` to `웹툰`; category settings preserved. Topic3444 and project `e8d6e7ca-37a8-4f9f-9cbb-81c15c9e7e02` assigned category18. Pacheon projects retain their existing category18 IDs.
- Shared webtoon editor capability is independent of the wuxia renderer/artwork format. Explicit webtoon profile, category, existing comic mode and saved image styles identify the shared UI. Genre, saved script, recordings and timing remain intact.
- Both speaking and silent scenes expose the existing cut-list component, thumbnail, dialogue association and seek action. Border retains its existing enabled scene AE editor and the same editing controls.
- Ordinary scene footage has a source-bound cut index using the same current video asset selected by the scene player. Asset, video/image SHA, editor duration and source window changes invalidate stale cuts.

## Existing media registration

- Border:102 existing continuous scene clips,102 actual-frame JPEG thumbnails. A popup/caption/camera effect is not counted as a new shot. No media generation or AE jobs were submitted.
- Local source SHA checked against stored video metadata. Prior full-decode evidence retained; actual middle frames inspected on five contact sheets. This is a thumbnail/index review, not a new full animation/anatomy approval.
- GCS upload/download SHA and database readback verified. All preexisting project-payload fields, script/voice/timing, progress, media and category settings preserved; only shared profile/cut index and category assignments added.
- Pacheon scene3's2.2MB full-size thumbnail exceeded the existing1MB display limit. Replaced only the index thumbnail with a compact JPEG of the same reviewed frame. Video and direction unchanged.
- Local receipts: `_dev/webtoon-category-editor-20261204/registration-receipt.json`, `registered-index.json`, `registered-thumbnails.json`, source snapshots and contact sheets in the primary checkout. These local files are not a public download bundle.

## Verification

- Next.js production build passed.
-8 focused category/cut/editor tests passed, including ordinary-video/image replacement and clock invalidation.
-25 existing AE save/request/source/effect/voice protection tests passed from `auth-web/`.
- Targeted ESLint and `git diff --check` passed.
- Deployment and authenticated browser review are recorded separately from local build and database evidence.
- First production browser readback showed102 cut lists, each with its connected current clip, including silent scene16. Opening a list exposed a legacy `dialogue_kind`/`kind` field mismatch; the common cut-dialogue helper now accepts both saved formats.
