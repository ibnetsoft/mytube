# URL product options, source inventory and original photos — 2026-12-21

## Requested behavior

Given a shopping product URL, read the actual option combinations, SKU identities, option prices, published current stock and original images; use the same combinations in the Naver product payload. Keep existing longform and voice work untouched, avoid duplicate products, and distinguish supplier inventory from the seller's domestic allocation.

## Implemented common web path

- New owner-authenticated, same-origin `POST /api/commerce/import-url` and product-registration UI control **URL로 옵션·재고·사진 불러오기**. It shares the existing bounded public source reader and queued local fallback used by URL commerce automation. It does not start a script, voice, video or marketplace publication.
- Added a commerce-only structured variant reader: explicit JSON-LD ProductGroup/hasVariant and single Product offers; Shopify embedded product JSON; AliExpress's publicly embedded SKU/property/price tables when present. No JavaScript evaluation, browser-cookie forwarding, cart probes, hidden endpoint signing or access-barrier bypass.
- Import only actual SKU rows; never generate a Cartesian product of selector values. Preserve explicit source IDs, all option axes/order/values and image-to-variant associations. Unknown positive quantity remains null; explicit stock 0 or OutOfStock stays 0. Sold counts, purchase limits and lower bounds are not stock.
- Preserve a separate per-variant source-inventory snapshot (source ID, adapter, quantity/availability, capture time). A seller's allocation can differ without rewriting that source evidence. The UI shows the capture time and distinguishes source availability from exact quantity.
- Incomplete or selected-option-only sources are marked incomplete. The common marketplace preflight prevents turning such a source into a fictitious single-option listing, even if a manual allocation quantity was supplied.
- Original product images are decoded, checked, hashed and imported into owner-bound source storage. Variant-specific images remain tied to their real variants even when also present in a shared gallery. Up to 100 SKU rows/32 source photos are bounded; larger data fails explicitly instead of silent truncation.
- Existing item identity is looked up before a product save: the import screen loads an existing catalog product without automatically overwriting its prices, stock, facts or photos. The source result and new original photos remain visible for review. Existing AliExpress item-number identity and market create/reconciliation guards remain in use.
- Product-form round trips now preserve non-color/size option axes, original evidence and inventory provenance. Previously these could be lost when reopening and saving a product.
- Initial Naver option names are mapped from the product's actual axes, and template import aggregates every color/size instead of only the first SKU. Zero-stock variants remain part of a product when another variant is sellable.
- Naver source-image preparation uploads in batches of up to ten: gallery stays within ten, while detail content retains every prepared source image. Naver inventory readback supports up to 100 combinations in its single product GET; the separate automatic inventory-sync service retains its existing 20-SKU scope.

## Actual AliExpress verification and limits

- Tested the user's exact item: https://ko.aliexpress.com/item/33063010093.html . Actual public read captured at `2026-12-21T11:26:27.691Z`.
- Actual structured response: AliExpress gallery data, **six original product photos**, **no full SKU table or exact per-option inventory**. The import returned `source_options_status=incomplete`, zero verified source SKUs, and a clear issue; no source quantity was invented.
- Re-read all six stored image files and verified their original SHA-256 hashes. Source upload/readback passed.
- The full AliExpress SKU/stock parser was validated with controlled structured fixtures. This is not a claim that this particular live URL supplied those SKU rows or current quantities.
- Accurate source options/stock for this live item still need supplier-provided structured data or an authorized supplier API. Merely seeing selectable colors/sizes or “available” in a browser does not establish a full SKU matrix or exact current stock. No paid data service was purchased.
- Existing NEWBANG internal product remained revision 2 / listing revision 3, with 84 seller-allocated variants at stock 1 each. Same item catalog count remained one; market jobs remained zero. No product/catalog update or public listing was made during the live source-read test.
- #3457 full project/progress hash and updated_at remained unchanged. Voice/video generation calls: zero.

## Verification

- Targeted commerce, product-form, Naver, source variants, stock/pricing, egress and order suites: **151 passed, zero failed**.
- Tests cover sparse combinations, zero vs hidden stock, large identities, conditional price exclusion, wrong item IDs, incomplete option axes, duplicate/oversized data, image bindings, facts/options preservation, 84-combination Naver readback, 14-photo upload/detail, and route owner/origin isolation.
- Final production build completed successfully. Source commit: `28130562f12e932fe15dac6ab85850d7840ba495`.
- Explicit source→Naver conversion test compares every option value, SKU, stock (including zero), third option axis and price adjustment; no extra/missing combination.
- Production deployment `dpl_3JTzCfVaZPFPxi3WL69XZ9hucjrq` reached READY with alias `studio.airing.work`, exact source SHA `28130562f12e932fe15dac6ab85850d7840ba495`.
- Authenticated production UI showed the six real source thumbnails, zero verified source options, the incomplete-option warning, and **existing product v2 reused**. Actual source capture at `2026-12-21T11:41:34Z` was processed automatically by the dedicated local product-source worker, with no manual job-result injection or catalog save.

## Live-discovered worker version defect and repair

- Initial production UI request used the server fallback. A long-lived dedicated product-source worker still held the previous transpiled modules and returned one representative photo, missing option-completeness metadata and an older AliExpress catalog identity. This was detected from actual UI and owner-scoped source-queue readback before any product save or marketplace request.
- Restarted **only** the dedicated `commerce_product_source_worker.cjs`, preserving all media/voice workers. The next identical-URL UI request automatically returned six images, the stable existing item identity and truthful incomplete-option status; the screen loaded the existing catalog product instead of offering a duplicate.
- Added version-bound queue identities and `reader_contract=commerce_url_options/v1` receipts. New consumers reject legacy completed results as `source_reader_stale`; an older worker cannot claim a differently versioned source key.
- The dedicated source worker now checks the reader file fingerprint between polls and reloads its own TypeScript module cache when those files change. It never restarts longform/voice workers or executes downloaded product-page scripts.
- Regression test reproduces a stale local-reader receipt and confirms it cannot become a versioned URL import.
- Final guard commit `cf31e73019c08cabc80eb545a0bee42fce2067e3` passed the production build and reached production READY in deployment `dpl_BgxvvR5awUjQkpDoRaeUKUiiggfU`, alias `studio.airing.work`.
- Repeated the actual authenticated import UI action against that final deployment. Owner-scoped source request and response both contained `reader_contract=commerce_url_options/v1`; the dedicated worker completed the request automatically. Actual final capture at `2026-12-21T11:45:33.852Z` returned stable catalog identity, six photos and incomplete source-options status. UI showed the updated capture time, retained the warning, and reused existing product v2.
- No product-save, video-start or market-publish control was used in UI verification. Final catalog/listing preservation readback remained product v2/listing v3/84 stock-one variants, one catalog item and zero market jobs.
