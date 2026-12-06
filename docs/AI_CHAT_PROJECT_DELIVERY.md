# AI chat → editable web project (2026-12-07)

Completed script and image cards expose project registration and a direct scene-editor link. A script creates one owner-assigned web project with its original scenes and completed source-bound images. Registering an image first also registers its source script. Images generated from an existing project attach to that exact scene.

The server verifies the actual persisted worker document and script SHA. Database functions atomically register the project, scenes, assets and source links. Source request/job links prevent duplicate projects. Repeat registration returns the existing project without resetting web edits or later image choices. Scene revisions and original-source checks reject stale image attachment; replacement requires confirmation and retains the old asset/history. Browser roles cannot read these private links or execute delivery functions.

The complete authored visual document remains in `original_worker_script`, source payload and scene metadata. Editable primary script/subtitles contain speech only, with canonical speaker metadata separate from spoken text. Imported timing is explicitly `ai_chat_planned`; it is not measured audio timing. Voice generation, video rendering and publishing are separate stages.

## Verification

- `node auth-web/tests/std-ai-chat-document.cjs`: speech/visual separation, named dialogue, silent scenes, planned timing, invalid blocks.
- `tests/std_ai_chat_project_delivery.sql`: transaction rollback using actual generated source plus private fixture copies. Tests creation under service_role, ownership, exact speech, image confirmation/history, stale versions, repeat registration preserving edits, no duplicates and restricted grants.
- `node auth-web/tests/std-ai-chat-delivery-live.cjs` (run from auth-web): authenticated actual web/DB/storage check. Opens registered scene, verifies image bytes/SHA and rendered image, edits/saves/reloads scene direction and subtitle text, checks repeat-registration preservation, then restores the original subtitle wording. Set `STD_CHAT_LIVE_BASE=https://studio.airing.work` for production. Uses only the existing authorized test user's session and sends no email.
- Existing cloud queue, scene context and production browser regressions passed, including cancellation/retry and version comparison/restore.
- `npm run build` passed.

Actual source: script request `28e3f4dc-92b7-43e6-8415-002ffe09af42`, image request `c5de76b6-32ed-4a6a-a036-4af3dc0b309a`. Project `521c8d35-a660-42b2-b329-296009dffb92` contains four scenes; scene 2 selects image asset `48ca931a-6ba0-47b2-bd8c-d4cbc0772637`, SHA256 `cc9102b004f41f95bd899e05ddcf4a333bd0ab58f7e755785f49db8cf04de6c2`.

Local actual browser evidence: `output/codex-local-console/chat/project-delivery-20261207/verification.json`, `scene-editor.png`, `chat-registered.png`. No new model generation was performed for registration verification.
