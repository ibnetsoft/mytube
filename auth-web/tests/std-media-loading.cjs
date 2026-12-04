const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const ts = require('typescript')

const filename = path.resolve(__dirname, '../lib/stdMediaLoading.ts')
const mod = new Module(filename, module)
mod.filename = filename
mod.paths = Module._nodeModulePaths(path.dirname(filename))
mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, filename)

const { prioritizedSceneNumbers, selectFallbackAssetsForScenes } = mod.exports
assert.deepEqual(prioritizedSceneNumbers(1, 53), [1, 2, 3, 4])
assert.deepEqual(prioritizedSceneNumbers(10, 53), [10, 11, 12, 13])
assert.deepEqual(prioritizedSceneNumbers(52, 53), [52, 53])

const assets = [
    { id: 'scene-1-drive', status: 'uploaded', asset_type: 'video', scene_number: 1 },
    { id: 'scene-2-storage', status: 'uploaded', asset_type: 'video', scene_number: 2, metadata: { gcs_signed_url: 'https://storage/2' } },
    { id: 'scene-8-drive', status: 'assigned', asset_type: 'image', scene_number: 8 },
    { id: 'audio-drive', status: 'uploaded', asset_type: 'audio' },
]
assert.deepEqual(
    selectFallbackAssetsForScenes(assets, [1, 2, 3, 4], true).map(asset => asset.id),
    ['scene-1-drive', 'audio-drive'],
)
assert.deepEqual(selectFallbackAssetsForScenes(assets, [8], false).map(asset => asset.id), ['scene-8-drive'])
const oldImage = { id: 'old-7', scene_number: 7, asset_type: 'image', status: 'assigned', created_at: '2026-12-03T10:00:00Z' }
const newImage = { id: 'new-7', scene_number: 7, asset_type: 'image', status: 'uploaded', created_at: '2026-12-04T10:00:00Z' }
for (const history of [[newImage, oldImage], [oldImage, newImage]]) {
    const selected = selectFallbackAssetsForScenes(history, [7])
    assert.deepEqual(selected.map(a => a.id), ['new-7'])
    // This is the restoration map used by background batches and the final pass.
    assert.equal(new Map(selected.map(a => [a.scene_number, a.id])).get(7), 'new-7')
}
assert.deepEqual(selectFallbackAssetsForScenes([
    oldImage, { ...newImage, metadata: { gcs_signed_url: 'https://storage/new-7' } },
], [7]), [], 'A direct replacement must not fall back to its old blob')
assert.deepEqual(selectFallbackAssetsForScenes([
    oldImage, { ...newImage, status: 'replaced' },
], [7]).map(a => a.id), ['old-7'])
assert.deepEqual(selectFallbackAssetsForScenes([
    newImage, oldImage, ...assets,
], [7, 8], true).map(a => a.id), ['new-7', 'scene-8-drive', 'audio-drive'])
console.log('PASS: media loader prioritizes current scenes and skips direct Storage assets')
console.log('PASS: only the latest active scene image is restored, including reversed history and direct replacements')
