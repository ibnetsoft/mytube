export const legacyGenerationMime = 'application/vnd.air.scene-video-generation+json'
// An old Gemini worker must never claim a new Flow request.
export const generationMime = 'application/vnd.air.scene-video-generation-flow+json'
// Legacy Flow consumers enforce landscape input. Keep apparel requests invisible
// to those consumers rather than allowing a racing worker to reject portrait jobs.
export const shoppingGenerationMime = 'application/vnd.air.shopping-scene-video-generation-flow+json'
export const sourceVideoGenerationMime='application/vnd.air.shopping-source-video-edit+json'
export const generationMimes = [generationMime, shoppingGenerationMime, sourceVideoGenerationMime, legacyGenerationMime]
