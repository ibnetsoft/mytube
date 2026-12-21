# Naver listing sales-readiness QA — 2026-12-21

## Scope and result

Inspected the active AIR web URL → catalog → Naver payload → upload → create → readback path. This task checks a potential sale, not a purchase transaction. No live product-create/update request, paid service, voice or video generation was performed. Existing longform/voice and the user's existing seller catalog remain unchanged.

## Defects repaired

- All source images previously passed through a 1000×1000 square rendition, including long specification/detail sheets. Naver now gets separate square gallery files and original-aspect detail files, with long sheets split in consecutive 6000-pixel-height tiles without dropping bottom content. Originals remain unchanged. Other markets' square photo rendition remains available.
- Detail HTML now fits mobile widths, includes confirmed customer-facing specifications and labels variant photos, while escaping source text and excluding internal cost/source bookkeeping facts. Stored image upload URLs replace every original/signed source URL before creating a listing; partial image mapping fails closed.
- Image upload batches respect both Naver's ten-file grouping and the existing egress relay byte ceiling (at most 8 MiB file data per batch; relay limit 12 MiB including multipart). Missing/changed source hashes, oversized files or incomplete upload responses prevent create.
- New Naver jobs retain an exact expectation derived from the final uploaded payload, excluding tokens. Readback compares detail text and all image URLs/order, gallery, title/category, notice/manufacturer/origin/A-S, delivery fees/addresses, option display names, actual SKU combinations, all option prices/stocks, total stock, usable flags and channel exposure. A SALE status alone cannot satisfy these checks. Mismatches enter `needs_reconcile`, block publication release and never re-POST a new product. Reconciliation uses the same checks.
- Naver's base price comes from a purchasable in-stock option instead of an unavailable first row. Current supported WEAR listings validate the published option-price bands without changing confirmed selling prices. Duplicate combinations/labels, invalid prices/stock totals and all-sold-out sale starts are blocked.
- Legacy AliExpress inferred option matrices require a verified full source catalog before registration. No synthetic Cartesian matrix is relabeled as verified supplier inventory.
- The owner-only registration summary now includes a sandboxed mobile/wide detail preview and all SKU/option/price/stock rows, even when mandatory commercial fields are missing.

## Actual supplied item

Source item: https://ko.aliexpress.com/item/33063010093.html

Owner-scoped read-only inspection of saved product `7af6c384-c104-4100-bc73-3016fb5c39bb`:

- Product revision **2**, Naver listing draft revision **3**, **84 existing allocated variants**, each domestic allocation **1**. Preserved without saves.
- This saved draft has **one** original photo. A separate later public URL capture returned six photos; these must not be described as already merged into this saved revision or as complete supplier SKU evidence.
- Readiness is **false**. All 84 selling prices are absent. Confirmed purchase cost KRW 50,000 is not a selling price. Final administrator pricing policy/fees/costs remain unconfirmed and were not guessed.
- Manufacturer/importer, A/S contact/guide, care/manufacturing date/warranty evidence, return/exchange fees, certification decision and final domestic sale conditions are incomplete.
- The source's full SKU matrix/exact source stock has not been verified. The AliExpress API application is awaiting review. The new preflight explicitly blocks the old inferred matrix until verified source data is available.
- No remote product number/public listing exists for this draft. Therefore actual customer-page insertion, checkout/order, delivery and live post-create API readback are not claimed complete.

## Validation

- **188 tests passed, zero failed** across supplier, commerce import/catalog/form, Naver payload/transport/readback, domestic market operations, stock/price synchronization, orders and egress.
- New tests cover 84 actual-row fixture roundtrips; missing/extra/mismatched SKU/options/prices/stock; missing images/text/notices/shipping/exposure despite SALE; no duplicate create on mismatch; publication hold; responsive escaped specification HTML; actual Sharp 1000×14000 image split into 6000/6000/2000 with bottom pixels retained; native upload URL replacement; 3 MiB files split by byte budget; and purchasable base price/option bands.
- Actual read-only record preservation: #3457 full project/progress hash and updated_at unchanged; existing product/listing versions and domestic allocation unchanged.
- Code source: `09166d05e54e1248a1fdf9594796723ab482a733`. Frozen-source web build passed, including TypeScript. Production deployment `dpl_6AZAmRTbUmF6AMZUFwa6QMCib5Ez` reached READY with `studio.airing.work` and the exact source SHA; Vercel's build also passed.
- Actual authenticated production UI: footer source `09166d05`; selected the saved NEWBANG v2 and ran the read-only Naver registration summary. Displayed 84 allocated options/84 total units and 98 input checks. Opened the actual detail preview in mobile (390px) and wide (860px) modes; confirmed readable specification text, original photo loading and complete photo silhouette at mobile width. The option table showed SKU/color/size, absent selling prices and allocated stock 1. Source verification and missing notice/price warnings remained visible; the final create control was disabled. No product/config save or create control was used.
- The single saved overview depicts a green-toned jacket. It is not verified color-specific photography for the 14 listed colors; the source-catalog gate remains necessary. The UI preview is an AIR expectation, not an actual published Naver customer page.

## References

- Current [Naver origin product schema](https://apicenter.commerce.naver.com/docs/commerce-api/current/schemas/%EC%9B%90%EC%83%81%ED%92%88-%EC%A0%95%EB%B3%B4-%EA%B5%AC%EC%A1%B0%EC%B2%B4): gallery URLs from product-image upload, representative and up to nine additional images, inventory and option fields.
- [Naver option-price FAQ 3364](https://help.sell.smartstore.naver.com/faq/content.help?faqId=3364): price bands, a zero-surcharge option and actually purchasable displayed prices. Current generic conversion supports WEAR only; other notice groups remain blocked until mapped.
- [Official option image guidance](https://github.com/commerce-api-naver/commerce-api/discussions/169): user-defined photos cannot be inserted into ordinary combination-option selectors; actual source-option photo labels are provided in the detail body. No AliExpress-style image selector is promised.
