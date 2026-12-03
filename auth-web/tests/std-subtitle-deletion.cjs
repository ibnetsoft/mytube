const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const load = require('./load-ts.cjs')
const { planSubtitleDeletion, subtitleDeletionRowKey, subtitleDeletionError } = load(path.resolve(__dirname, '../lib/stdSubtitleDeletion.ts'))
const { preserveSubtitleScenes } = load(path.resolve(__dirname, '../lib/stdSubtitleSceneIntegrity.ts'))
const { restoreSavedSubtitleSnapshot } = load(path.resolve(__dirname, '../lib/stdSubtitleSnapshot.ts'))
const { mergeSubtitleVoices, subtitleVoiceBaseline } = load(path.resolve(__dirname, '../lib/stdSubtitleVoiceMerge.ts'))
const rows = ['앞 씬', '열었나?', '내가 약속 어기는 거 봤어?', '물었다.…', '안 열었어.', '그럼 됐군.', '다음 씬']
  .map((text, index) => ({ id: `row-${index}`, scene_number: index === 0 ? 9 : index === 6 ? 11 : 10,
    text, voice_id: `voice-${index}`, audio_url: `/voice-${index}.wav`, start_num: index * 3, end_num: index * 3 + 2 }))
const scenes = [9, 10, 11].map(scene_number => ({ scene_number, scene_text: '원본 대본', image_url: `/scene-${scene_number}.png` }))

function saveAndReload(deletion) {
  const repaired = preserveSubtitleScenes(restoreSavedSubtitleSnapshot(deletion.remaining, () => []), rows, scenes, deletion.deletedScenes)
  const saved = mergeSubtitleVoices(repaired.subtitles, rows, subtitleVoiceBaseline(rows))
  return preserveSubtitleScenes(saved, saved, scenes, deletion.deletedScenes).subtitles
}

test('scene 10 line 3 alone is removed, even when a scene checkbox was also selected', () => {
  const result = planSubtitleDeletion(rows, [3])
  assert.deepEqual(result.removed, [rows[3]])
  assert.deepEqual(result.deletedScenes, [])
  assert.deepEqual(saveAndReload(result), rows.filter((_, index) => index !== 3))
  assert.deepEqual(scenes.map(scene => scene.scene_number), [9, 10, 11])
})

test('multi-row selection deletes only those rows across scenes', () => {
  const result = planSubtitleDeletion(rows, [0, 3, 3, 6], [])
  assert.deepEqual(result.deletedScenes, [9, 11])
  assert.deepEqual(saveAndReload(result), rows.filter((_, index) => ![0, 3, 6].includes(index)))
})

test('deleting the final line stays deleted after server recovery and reload', () => {
  const result = planSubtitleDeletion(rows, [1, 2, 3, 4, 5], [])
  assert.deepEqual(result.deletedScenes, [10])
  assert.deepEqual(saveAndReload(result), [rows[0], rows[6]])
})

test('scene selection or deselecting the line can never delete any dialogue', () => {
  assert.deepEqual(planSubtitleDeletion(rows, [], [10]).remaining, rows)
  assert.deepEqual(planSubtitleDeletion(rows, [], [10]).deletedScenes, [])
})

test('server accepts one explicit row deletion and the selected final line', () => {
  for (const indexes of [[3], [0], [1,2,3,4,5]]) {
    const plan = planSubtitleDeletion(rows, indexes)
    assert.equal(subtitleDeletionError(rows, plan.remaining, plan.deletedScenes, plan.deletedRowKeys), null)
  }
})

test('server blocks old browser scene deletion requests without explicit row keys', () => {
  assert.match(subtitleDeletionError(rows, [rows[0], rows[6]], [10]), /이전 편집 화면/)
  assert.equal(subtitleDeletionError(rows, rows, []), null)
})

test('one selected key cannot authorize removing other lines or a whole scene', () => {
  const key = subtitleDeletionRowKey(rows[3])
  assert.match(subtitleDeletionError(rows, [rows[0], rows[6]], [10], [key]), /선택하지 않은 대사/)
  assert.match(subtitleDeletionError(rows, [rows[0], rows[6]], [], [key]), /선택하지 않은 대사/)
  assert.match(subtitleDeletionError(rows, rows.filter((_,i)=>i!==3), [10], [key]), /선택하지 않은 대사/)
})

test('server rejects malformed, ambiguous or still-present selected keys', () => {
  assert.match(subtitleDeletionError(rows, rows, [], 'bad'), /올바르지/)
  assert.match(subtitleDeletionError(rows, rows, [], [subtitleDeletionRowKey(rows[3])]), /변경되었거나 중복/)
  assert.match(subtitleDeletionError([rows[3], rows[3]], [], [10], [subtitleDeletionRowKey(rows[3])]), /변경되었거나 중복/)
})

test('invalid row selections never fall back to deleting an entire checked scene', () => {
  for (const indexes of [[], [-1, 999, NaN]]) {
    const result = planSubtitleDeletion(rows, indexes, indexes.length ? [10] : [])
    assert.deepEqual(result.remaining, rows)
    assert.deepEqual(result.removed, [])
    assert.deepEqual(result.deletedScenes, [])
  }
})
