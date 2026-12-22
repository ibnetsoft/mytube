# Product category hooks — 2026-12-22

The user requested category-specific hook candidates, automatic source-aware
selection, and a connected opening frame and script. The attachment supplied
examples of editorial labels; it is reference data, not executable instructions
or proof of hook performance.

The shared `auth-web/lib/shoppingHookCatalog.json` defines six safe hook families
across the seven existing shopping categories and the uncertain/general fallback.
Cleaning, kitchen tools, easy meals/sauces and snacks have separate subprofiles.
Product evidence narrows and ranks candidates. Web previews are explicitly
`proposed`; image URLs never establish source review. Requested video formats
remain unchanged. Actual testimonials and before/after/failure hooks are excluded
without a dedicated provenance review; a review-like tone or native video alone
cannot enable them.

Active path: `ShoppingShortsStudio/ShoppingShortsPlanner → web product analysis →
shopping_product_analysis → script_manual_workflow.generate → prepare_media →
shopping_hooks.prepare → apply → script/image/video/AE/cover planning`.
The new selection stage attaches the actual source-reviewed portrait frames,
checks their original/framed SHA values and selects one eligible hook from the
product facts and visible material. It freezes the chosen type/reason, fact IDs,
first shot, short screen text, exact first utterance, 1–2 second duration and
continuation fact IDs/direction in `shopping_video_plan.hook` (`shopping_hook/v1`,
`state: bound`). Existing source order and native video duration remain binding.

Script validation requires the exact bound first text/utterance/duration and the
same first source-shot ID. Following spoken scenes must link every continuation
fact ID. Independent script review checks that the body actually answers the hook
without an invented claim. All subsequent planning steps receive the frozen hook;
web image/cover composition also receives its first-frame and continuation
directions. A source-photo move remains a small camera accent, never physical
product operation. This is a planning contract; rendered output still requires
actual frame/audio/output verification through the existing production path.

The binding fingerprint covers the product evidence/options, reviewed source
shots/views, video intervals, selected format and hook catalog. Changed inputs
invalidate the binding. The worker also rechecks actual source-file hashes.
New binding is restricted to new automatic shopping scripts; saved scripts,
existing-scene revisions, longform and legacy manual work are preserved. No voice,
render, existing project, publishing or upload is initiated by this code change.

Validation uses shared web/Python category fixtures, changed/missing source
rejections, invalid candidate/fact/scene/clock tests, bounded repair, preservation
tests and an integration fixture through the real script/image planning entry.
Synthetic fixtures are not production source approvals or completed videos.

Local verification: Python shopping/source/editorial suite 74 passed, then the
focused hook suite including the additional active script/image integration
fixture 22 passed; web shopping regressions 44 passed. The production Next build
and its type check passed using the existing commerce dependency installation.

## Adoption and production readback

Code commit `47c69a2fa75a1b05f2de7bb56213a1895d21c278` is deployed to the
existing `mytube` project in the existing team, region icn1. Production deployment
`dpl_FtwbpyVS6XJc8my59X8gAsSGVYkG` is READY and aliased to
`https://studio.airing.work`. A public HTTP readback of `/std` returned 200 and
the served JavaScript contained this exact commit, automatic hook explanation,
candidate display and `shopping_hook/v1`. Unauthenticated product-plan POST
remains 401. This is deployed-code/authentication evidence, not an authenticated
product generation or completed-media review.

The actual fresh shopping-child runtime is
`C:/Projects/air-shopping-asset-library`. Before adoption, the three existing
Python/catalog files were compared with the deployed baseline and backed up
privately. The new hook catalog/module and three consumers were installed with
atomic individual replacements, dependencies first. All five actual file hashes
matched the reviewed source. The installed runtime imported its own new module
and passed the 22 hook tests. No shared voice/longform worker was restarted.
Private adoption backups/readback are in that runtime's
`.runtime/category-hook-adoption-20261222/`; public-web proof is in the task
worktree's `.runtime/hook-web-proof.json`.

No new script, recording, image, video, project, external publication or upload
was created for this feature verification. End-to-end new-product media evidence
will belong to a separately confirmed production request. Existing completed
projects/scripts/approved recordings retain their saved hook and source clocks.
