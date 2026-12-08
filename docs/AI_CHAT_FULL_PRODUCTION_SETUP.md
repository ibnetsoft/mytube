# Chat full production settings

The user-web chat offers **전체 제작** beside its existing script/image actions.
The first delivery is a settings and consent flow, not a production dispatcher.

1. Enter a production request, open 전체 제작, and review all effective script,
   country/era/language, image/direction/layer/state and additional settings.
2. Select voice audition/confirmation strategy and optional casting preferences.
3. Choose final video only or YouTube delivery, target channel and visibility.
4. Review the complete settings and permitted stages. Explicit confirmation is
   required; public publishing requires an additional explicit confirmation.
5. Save an immutable, owner-scoped `ai_chat_full_production_settings/v1` record.
   Saved plans can be reopened after reload and copied to a new settings record.

`/api/std/ai-chat/production-plans` uses the existing authenticated user/authorized
impersonation path. GET returns up to ten owned plans and public channel labels;
POST validates and canonicalizes all fields and derives the exact stage scope.
An identical UUID retry returns the existing record. Changed input or a UUID
owned by another account is rejected. No OAuth credentials reach the browser.

`std_ai_chat_production_plans` is RLS-enabled with browser roles denied. The server
role has SELECT/INSERT only. Settings records have the sole `setup_confirmed`
status and the API explicitly returns `execution_enabled: false`. The interface
states that saving starts neither production nor an upload. Worker request queues,
scene edits, publishing requests and media assets are untouched.

The next implementation must create a separately authorized, version-bound run
with stage dependencies. A saved target is not a publishing entitlement: verify
channel permissions and current credentials before accepting an executable run.
Keep manual script creation, source/audio preservation and scoped public release
authorization. Integrate actual voice auditions, reviewed source assets, final
recording clock, frozen render submission and idempotent upload receipts.

Verification: `node auth-web/tests/std-ai-chat-full-production.cjs` (run from
`auth-web/` as `node tests/std-ai-chat-full-production.cjs`) exercises the real
API/database and browser confirmation/reload/Thai UI without enqueuing production.
`STD_CHAT_SETUP_BASE=https://studio.airing.work` selects the deployed check using
the existing integration-test project's owner. Tests create only SETUP-TEST
settings and write an exact-ID cleanup SQL file under ignored `.codex-temp/`.
