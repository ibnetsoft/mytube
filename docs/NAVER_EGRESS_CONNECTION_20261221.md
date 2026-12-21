# Naver own-store egress connection — 2026-12-21

User scope: obtain the AIR API caller IP and connect Naver SELF for the current owner's store. No API agency application, new paid networking, product publication, longform or voice changes.

## Verified infrastructure

- Existing AIR local work server public IPv4: `14.39.52.22`, independently observed through ipify and AWS checkip. This is an observed ISP address, **not a guaranteed static address**.
- Dedicated pull worker `scripts/naver_egress_worker.cjs`; no inbound listening port. Owner-bound encrypted requests/responses use service-role-only `global_settings`, short expiry and atomic claims. A separately generated private `NAVER_EGRESS_ENCRYPTION_KEY` must match in the worker configuration and encrypted production environment. Do not derive this from independently provisioned database credentials. Only Naver Commerce API HTTPS targets are accepted. Account revision/revocation and expected IP are rechecked before dispatch. Ambiguous mutations are not replayed.
- Selected owner only: production `NAVER_EGRESS_MODE`, `NAVER_EGRESS_OWNER_HASH`, `NAVER_EGRESS_WORKER_ID`, `NAVER_EGRESS_EXPECTED_IP`. Other owners and Coupang retain their existing transport. No credentials committed or exposed by the status endpoint.
- Windows task `AIR-Naver-Egress` runs hidden with the existing user's interactive logon, starts at logon and restarts after failure. Only this new dedicated worker was restarted; shared production/voice workers were untouched. Existing host must remain on and signed in; this is not an independent cloud server.
- Separate process to private queue to scheduled worker to encrypted response roundtrip passed at `2026-12-21T10:04:46.054Z`, observed IP `14.39.52.22`.
- `GET/POST /api/commerce/domestic/egress` uses existing AIR authentication and same-origin mutation checks; exposes only the current owner's caller status/IP. Anonymous production request returns HTTP401. POST performs a live queue roundtrip. User-facing control is in shopping shorts → domestic product management → Naver.

## Code and release evidence

- Commit `6a2d2bcc9d3c5030d8e590027eb1c5c7aad2abea` on `codex/commerce-operations`.
- Typecheck and production `next build` passed. Domestic registration/inventory/order/egress regression suite: 96 passed, 0 failed.
- Production deployment `dpl_3sbZvrx29PdmM2vM3qLGvC183gYS` is READY; `studio.airing.work` alias verified.
- All Naver token/category/image/product/inventory/store/order calls use the relay for the selected owner. No media generation, uploads, existing project edits or voice API calls were performed.
- #3457 full project/progress payload hash and updated_at remain unchanged by the preservation readback.

## Naver registration

- User explicitly approved final app registration/key issuance in this conversation.
- Actual Naver registration completed for `AIR Studio 스토어`, store `쥬얼리앤러블리`, caller IP `14.39.52.22`.
- Selected groups: 상품/N배송, 판매자정보, 주문 판매자. Inquiry and settlement groups excluded.
- Naver displayed registration completed and application active. ID/secret are confidential and excluded from this report. AIR credential save, actual OAuth and store-read verification are separate evidence steps recorded below when completed.
- AIR credential save verified by UI and bounded DB readback: one Naver account, state `saved`, revision1. No market listing jobs created.

## Integration correction

- First production roundtrip reported a private dispatch/envelope error even though the worker heartbeat and local roundtrip were healthy. This was not a Naver IP rejection and no Naver request was sent by that probe.
- Removed the assumption that local and cloud Supabase credential strings are identical. The relay now requires its own shared random envelope key, configured privately on both sides; database and market credential settings were not changed. Missing key fails closed.
- Added a separate read-only `accounts` action `store`, gated by the current owner's authenticated Naver account and exact account revision, and a user-web store lookup button. The official [seller/channels](https://apicenter.commerce.naver.com/docs/commerce-api/current/get-channels-by-account-no-sellers) response is validated; only store name and channel identity are returned, excluding TalkTalk identifiers and unrelated fields.
- Final application commit `97f99d92a8a8a40e8e141964a2b865d8f410d2f0`; production deployment `dpl_ZjXCg2E2omWz1vu9TYgy9GjrTUpR` READY with `studio.airing.work` alias. Final local build and 97 regression tests passed.
- **Actual authenticated production-web probe passed after the dedicated key correction**: UI displayed “운영 웹 왕복 확인 완료” and “운영 웹과 호출 서버의 왕복 연결 및 공인 IP를 확인했습니다.” This is a cloud Function → private queue → existing work server → encrypted response roundtrip, not just the local test.
- **Actual Naver OAuth SELF authentication passed through that production route**: UI displayed “공식 API 인증을 확인했습니다.” Bounded account DB readback is `authenticated`, revision2, `verified_at=2026-12-21T10:21:44.056Z`. Market publication jobs remain zero. This establishes real credentials, API IP acceptance and token issuance; store data readback is recorded separately.
- **Actual official Naver seller-channel read passed through the authenticated production-web account**: the latest user-web button “연결 스토어 조회” displayed “네이버에서 확인한 연결 스토어: 쥬얼리앤러블리”. No manual credential repair or direct dynamic cloud request was used for this read.
- Native user-web inspection also found Chrome inserting the AIR login into the blank add-account form. The saved Naver account was independently authenticated and was not altered. The API secret input was changed from `autocomplete=off` to the dedicated `new-password` hint to avoid ordinary login autofill. This is a web form correction, not a browser/password-manager setting change.
- Form correction commit `4f0e882af8a168d747ed60f7518b1f57169c70e7`, local production build passed, final production deployment `dpl_BbPhrx7eejkjuyXh5HyMrKkWmQp1` READY with `studio.airing.work` alias. OAuth/worker/store logic is unchanged from the verified `97f99d92` release. The accidentally autofilled unsaved fields were also cleared through the UI; the saved authenticated account remained unchanged.
- Final native user-web reload displayed build `4f0e882a`. Reopened the shopping-short product-management Naver form: both application ID and secret stayed empty after opening, scrolling and another state capture, without manually clearing them. The existing account remained authenticated. This verifies the observed login-autofill case on the user's Chrome session; browser hints are not a guarantee against every password-manager override.
- Final `4f0e882a` native user-web store lookup passed again and displayed `네이버에서 확인한 연결 스토어: 쥬얼리앤러블리`; credential inputs remained empty. Final page is left on this connected-account result, with no blocking registration or save dialog.

## Cost, availability, and Seoul region

- No new paid subscription, static-IP product or payment was enabled. Existing Vercel/Supabase usage remains subject to the existing account's plan and metering.
- Vercel Advanced Networking was observed OFF. Its billing page also displayed an existing overdue/payment-failed warning; no billing action was taken.
- User plans to move Vercel to Seoul (`icn1`). Region selection alone does not make outbound IP static. No region setting was changed in this task. The selected local Naver relay remains compatible with the planned move.
- [Vercel regions](https://vercel.com/docs/regions), [Static IPs](https://vercel.com/docs/networking/static-ips): default egress dynamic; separate Pro static IP option currently $100/project/month plus regional data transfer. Not purchased.
- On IP change, requests stop; update both the Naver app allowlist and the selected owner's expected-IP configuration, verify the worker and redeploy. Never silently fall back to dynamic Vercel egress.
