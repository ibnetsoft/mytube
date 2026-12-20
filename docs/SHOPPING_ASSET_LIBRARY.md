# Shopping Shorts asset library v1

The shopping-only entry is **토픽 제출 → 쇼핑 쇼츠 → 공통 자산 라이브러리 → 모델·템플릿 선택**.
It contains 12 generated fictional adult Korean models (two per gender and age
band: 20s, 30–40s, 50–60s), four tops/outerwear storyboards, three portrait
backgrounds and two synthetic outfit previews. Body and styling filters select
existing identities; they do not alter faces or manufacture new identities.

## Sources and readiness

`auth-web/lib/shoppingAssetLibrary.v1.json` is the shared web/Python catalog.
Each optimized image under `auth-web/public/shopping-library/v1/` is tied to
its actual dimensions, SHA256 and retained source PNG hash. Original PNGs and
full-body/hand review contact sheets are retained locally under
`output/shopping-library-20261220/`. All 12 full-body references and their hand
crops, three empty backgrounds and two outfit demos were visually reviewed on
2026-12-20. Review covers reference identity, anatomy and framing only.

The neutral gray reference wardrobe and blue sweatshirt/navy blazer previews
are **not the sales product**. The UI identifies demos explicitly. Reference
readiness is `references_prepared_product_images_need_review`, never completed
product try-on or verified real-world sizing/performance. No particular sales
product or shopping production job was generated for this library release.

## Request and worker path

The shopping form submits `shopping_asset_selection` v1 with allowlisted IDs and
gender/age/body/style preferences. No client-supplied library path is accepted.
Existing `topic_submissions.request_data` stores the selection; no schema change
is required. Longform and ordinary Shorts reject this shopping-only field and
retain their prior request shape. Legacy shopping requests without the field
receive no retroactive library choice.

The product's own name/category takes precedence over outfit mentions in its
description. Supported tops/outerwear classification enables automatic assets;
electronics and unresolved product categories keep the product-focused path.
Explicit user type/model/template/background choices take precedence. A clear
women's/men's category narrows automatic gender selection unless overridden.
Age/body/style are user preferences, not facts inferred from an unrelated ad.
The URL seed produces the same automatic model in web and Python.

`worker.shopping_product_analysis.analyze_product` freezes the normalized choice
even when auto resolves to no apparel, then binds the source-checked library
plan and confirmed-duration shot weights. The actual manual script workflow
passes this plan and **existing local reference files** to each script/prompt
stage. A changed choice invalidates later generation and requires reanalysis
from the script stage; previous versions are retained. The nonmanual brief path
uses the same analyzer. The saved project structure carries the selected assets
into subsequent image/cover composition instructions.

`worker.shopping_asset_library.prepare_imagegen_arguments` prepares actual image
attachments for the authorized product-image operator. It requires every
template view to have a readable local product photograph, matching product
fingerprint, SHA256 and source-bound pixel review. It verifies model/background
files against the catalog and rejects using library references or demo garments
as product evidence. Missing product details remain missing; it never invents
backs, lining, measurements or efficacy. This preparation helper is not a new
image generation provider, proof of attachment to a generation call, a product
pixel review, or a completed try-on.

## Verification scope

Regression coverage checks real asset decoding/hashes, shared category/gender
decisions and deterministic selection, filters and submitted IDs, pending-only
API persistence, source-bound argument preparation, both apparel and nonapparel
manual stages, selection invalidation and existing Shorts/longform behavior.
Production browser verification exercises the form without submitting a new
script or changing an existing project.

## Actual apparel test and common-path corrections (2026-12-20)

The separately authorized test uses the official UNIQLO KR AIRism cotton
oversized crewneck half-sleeve product, URL colorDisplayCode=09 (BLACK), a
30-second Korean portrait project and automatic model/template/background IDs.
The first real read exposed a generic NAVY og:image despite the selected BLACK
option and a missing Korean crewneck abbreviation. The web and Python readers
now parse only plain public product-state JSON, verify the requested product,
color and size, and keep unrelated/shared-color images outside selected-variant
references. They never execute the page's JavaScript. Prices/stock are not
inferred from another representative variant.

The worker's product-analysis CLI stage now receives its bounded evidence JSON
inline instead of depending on another local shell service to read a request
file. Reviewed local product views and one actually reviewed wearing reference
have separate, source-checked handoffs to prompt preparation and real imagegen
arguments. A missing production review does not authorize generated product
pixels; at script-planning time it also does not replace the user's realistic
wearing composition with generic cards without authorization.

Shopping template weights supply the derived Shorts beat clock, and the manual
package materializes image/video prompts and planned durations into the actual
scene fields consumed by the web claim route. Revisions include the current
shopping stage output for preservation checks. Individual shopping shots and
explicitly selected clips have their own prompt-readiness predicate; they do
not require a longform 2x2 grid or a legacy story-category ID. Other project
types retain their previous readiness/category rules.

Actual test evidence and retained rejected drafts live in
`output/shopping-apparel-e2e-20261220/v1/`. Source collection, prompt approvals,
generated source images, voice/video production, final render and authenticated
playback remain separate evidence states. Consult that record for the current
completed stage; this implementation note does not establish final MP4 delivery.
