# Thai chat locale (2026-12-07)

The active STD interface language travels through the authenticated, nonce-checked popup bridge. The popup remembers it for reload and standalone/all-page use, and follows subsequent parent language changes without resetting the conversation or draft.

Thai copy covers controls, status/history labels, errors, script settings, image registration, comparison and scene command controls. Original user messages, script text, source titles, media and production language settings remain source-bound. New conversational replies use the language selected when the request was sent.

`std_ai_chat_requests.reply_locale` persists that selection. The service-only `std_ai_chat_enqueue_localized` holds the existing owner-thread lock and atomically sets it during enqueue. Retransmission cannot change the same request's language, and retry retains it. The legacy enqueue RPC remains available to existing clients and defaults to Korean.

The local integrated worker adds the saved language to its question/scene-edit response instructions, including the Thai names of the actual web controls. It preserves the chosen language of scripts, subtitles and audio. Fixed production completion messages are localized as interface text. No script or image generation is needed to verify a conversational Thai reply.

Verification commands: `node tests/std-ai-chat-locale.cjs`, `node tests/std-ai-chat-thai-browser.cjs` from auth-web; `python -m pytest tests/test_codex_cloud_chat.py -q`; and the rollback-only `tests/std_ai_chat_locale.sql`. The existing queue, context, production and conversation browser checks also pass.

Actual live worker evidence is saved separately under `output/codex-local-console/chat/thai-locale-20261207/verification.json` and `reply-arrival.png`. The local worker returned a Thai greeting to a Korean verification request with saved locale `th`, without changing the test projects or scenes. Production deployment is followed by a separate authenticated production round trip.
