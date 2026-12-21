# AliExpress official supplier connection

## Implemented scope

AIR web settings → **상품 수집 · 공급처** owns the App Key/Secret settings, OAuth account connection, refresh and read-only product verification. Credentials use the existing encrypted owner-scoped server store. Public responses contain a masked key suffix and connection status, never secrets or tokens. No new subscription or paid proxy was purchased.

Once connected, the common commerce URL importer uses `aliexpress.ds.product.get` before public-page acquisition for that owner's AliExpress item URLs. It retains actual SKU combinations and stable source IDs, normal SKU prices and currency, `sku_available_stock`, separate availability and original image/variant associations. An availability boolean is not a numeric stock quantity. Missing quantity stays unknown; no inferred Cartesian combinations. Source capture time/country/currency are recorded. Existing internal products are reused without automatically replacing domestic allocation, purchase costs or selling prices.

Connection failure, missing permission or malformed official data is reported explicitly rather than substituting a scraped page as a full SKU result. Owner/app revisions invalidate source caches; OAuth handoffs are nonce-bound, expiring and single-use; configuration and refresh writes use version checks. Supplier verification reads metadata and image URLs; product import separately downloads and checks actual image files through the existing safe source/image path.

Current common catalog limits: 100 SKU rows and 32 distinct images. Oversized catalogs require splitting; they are never silently truncated to claim a complete import. This work does not change the existing 20-SKU automatic inventory synchronization limit, market submission requirements, longform production or voice.

## Application and connection procedure

1. Open the [current AliExpress Open Platform](https://openservice.aliexpress.com/). Sign in and complete developer qualification. Console requirements may include business registration documents, company/contact information and agreements; submit accurate actual information.
2. Apply for an app/use case supporting **Dropshipping product reads**, then obtain permission for **`aliexpress.ds.product.get`**. An Affiliate-only app or seller own-product management permission is not a substitute. The [legacy official product schema](https://developer.alibaba.com/docs/api.htm?apiId=60452) documents SKU/property/image fields; follow the current console for app categories, eligibility and quotas. The [official platform migration notice](https://developer.alibaba.com/docs/doc.htm?articleId=121124&docType=1&treeId=556) identifies the new console.
3. Suggested app name: `AIR Studio 상품 수집`. Suggested purpose: `Read authorized AliExpress product metadata, actual SKUs, available inventory and original product images from a submitted item URL for the owner's domestic commerce catalog. No automatic purchases.` Supply actual website, support and privacy details if requested.
4. Register this exact OAuth callback for production:

   `https://studio.airing.work/api/commerce/aliexpress/oauth/callback`

5. After app/permission approval, enter App Key and App Secret directly into **AIR → 설정 → 상품 수집 · 공급처** and save. Do not send secrets/tokens in chat. Keep KR/KRW/EN for the initial Korea-targeted read, or save the required destination/currency/language.
6. Click **AliExpress 계정 연결**, sign in/approve the authorized account in the official screen, then return to AIR. This is a separate step from saving the app.
7. Use **API로 옵션·재고·이미지 확인** with `https://ko.aliexpress.com/item/33063010093.html`. Compare actual SKU count, zero/positive/unknown quantities and source image count. Then use **상품관리 → URL로 옵션·재고·사진 불러오기** to import and verify stored files. Source quantity is a snapshot, not reserved domestic stock.

The [official authorization description](https://jaq-doc.alibaba.com/docs/doc.htm?articleId=120687&docType=1&treeId=727) describes authorization-code exchange, token expiry and refresh. The implementation uses the SG IOP OAuth/system/business endpoints, standard Node HMAC request authentication, and fixed permitted methods; live app compatibility must be checked against the approved current app before claiming a completed integration.

## Current application state

The user's 2026-12-21 screenshot shows **Under Review**, with a stated **2–5 working days**. It also shows **Self-developed**, described on that page as an AliExpress overseas seller developing for related sellers without commercial profit. This qualification must not be assumed to grant external Dropshipping product-read access. After review, verify the available app category and exact permission; use platform support for the correct Dropshipping qualification if it is not offered. Do not cancel or resubmit the user's qualification without a specific reason and authorization. No app key, OAuth connection or authenticated real-product API response was established in this task at the time of this record.

## Costs

The legacy API document labels the method free, but this is not a guarantee of the current app's eligibility, quotas or charges. Confirm these in the approved current console. AIR does not auto-purchase API plans, a paid scraper, proxy or new hosting service. Explain any necessary new charge to the user before incurring it. Existing hosting/storage services continue under their current plans.

## Verification record

- Code source: `c8b74d22b755e676d50d10c9eeb525f3d0c1ee56`.
- Final targeted supplier, commerce URL, form, integration, operations, domestic listing, stock/price sync, order and egress regression suites: **179 passed, zero failed**. This includes encrypted owner isolation, single-use OAuth nonce/origin/revision checks, refresh concurrency and expiry, explicit zero/unknown inventory, sparse SKU combinations, source IDs, image mapping, oversized catalog rejection and API errors without public-worker substitution.
- Final frozen-source production build: passed, including TypeScript validation and the new AliExpress API route. Existing project lint skipping remains unchanged.
- Only the dedicated product-source worker was refreshed to the new reader contract `commerce_url_options/v2`; no media/voice worker was restarted.
- Read-only preservation checks: #3457 full project/progress payload hash and updated_at unchanged; existing NEWBANG catalog remains revision 2, Naver draft revision 3, 84 variants, each domestic allocation 1.
- Production deployment `dpl_AfJzNDrczwzJxPaCnjQBniYNPxvU` reached **READY**, alias `studio.airing.work`, exact source `c8b74d22b755e676d50d10c9eeb525f3d0c1ee56`. The Vercel build also completed successfully.
- Actual authenticated production UI verified at **2026-12-21 12:15 UTC**: selected Settings → 상품 수집·공급처; correct production callback; blank App Key/Secret fields without autofilled credentials; KR/KRW/EN defaults; setup/cost guidance; saved-app-absent state; disabled account/product verification until configuration; both upper app form and lower connection/URL sections visibly laid out within the scroll area. The existing product editor tab was preserved and no app settings were saved using dummy credentials.
- Production unauthenticated GET state and POST verify both returned **401** with private/no-store headers. These probes did not call AliExpress or modify catalog/project data.

Mock response tests are functional checks, not proof of live API authorization or supplier inventory. No market registration, payment, voice or video generation is part of this connection task. Current live blocker is developer/app permission issuance; no fabricated keys or simulated API connection were saved.
