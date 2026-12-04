/* Technical pose/region tests only: no speech rows or production approval. */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto')
const root = path.resolve(__dirname, '..'), load = require('../auth-web/tests/load-ts-module.cjs')
const core = load(path.join(root, 'auth-web/lib/airMotionPlan.ts'))
const hash = b => crypto.createHash('sha256').update(b).digest('hex')
async function main() {
  const out = path.resolve(process.argv[2]), dir = path.join(out, 'assets')
  const prep = JSON.parse(fs.readFileSync(path.join(out, 'preparation.json')))
  const approvalHash = hash(fs.readFileSync(path.join(out, 'local-test-authorization.json')))
  const assets = [], files = {}, sourceFile = path.join(dir, 'source-artwork.png')
  const source = { id: 'source', kind: 'image', sha256: hash(fs.readFileSync(sourceFile)), width: 1280, height: 720 }
  assets.push(source); files.source = sourceFile
  function child(id, name) {
    const filename = path.join(dir, name)
    assets.push({ id, kind: 'patch', sha256: hash(fs.readFileSync(filename)), width: 1280, height: 720, parent: { id: source.id, sha256: source.sha256 } })
    files[id] = filename
  }
  for (const [id, name] of [['closed', 'mouth-closed.png'], ['half', 'mouth-half.png'], ['open', 'mouth-open.png'],
    ['left', 'eye-left-closed.png'], ['right', 'eye-right-closed.png'], ['plate-hair', 'plate-hair.png'],
    ['plate-cloth', 'plate-cloth.png'], ['plate-both', 'plate-both.png'], ['hair', 'hair-layer.png'],
    ['cloth', 'cloth-layer.png'], ['hair-mask', 'hair-mask-rgba.png'], ['cloth-mask', 'cloth-mask-rgba.png']]) child(id, name)
  const box = r => r.map((v, i) => v / (i % 2 ? 720 : 1280))
  const blink = { mode: 'blink', sourceId: 'source', character: 'provided-source-character', boxes: [box([490, 218, 612, 277]), box([664, 209, 789, 273])],
    ranges: [24, 72, 120, 168, 216].map(start => ({ start, end: start + 5 })),
    patches: [{ pose: 'left', assetId: 'left' }, { pose: 'right', assetId: 'right' }], keys: [], receiptHash: approvalHash }
  // Existing expression overlays can explicitly display a prepared patch with
  // no speech/audio binding. These ranges are a pose chart, never fake dialogue.
  const poses = ['closed', 'half', 'open', 'half', 'closed', 'open', 'half', 'closed', 'open', 'closed']
  const faces = ['closed', 'half', 'open'].map(pose => ({ mode: 'expression', sourceId: 'source', character: 'provided-source-character',
    boxes: [box([587, 346, 720, 440])], ranges: poses.flatMap((p, i) => p === pose ? [{ start: i * 24, end: (i + 1) * 24 }] : []),
    patches: [{ pose: 'active', assetId: pose }], keys: [], receiptHash: approvalHash }))
  const protectedBoxes = [[487, 207, 790, 485], [500, 485, 802, 615], [140, 515, 441, 669], [220, 616, 1160, 720]].map(box)
  const region = role => {
    const info = prep.source.regions.find(r => r.id === role)
    const points = info.points, left = Math.min(...points.map(v => v[0])) - 1, top = Math.min(...points.map(v => v[1])) - 1
    const right = Math.max(...points.map(v => v[0])) + 2, bottom = Math.max(...points.map(v => v[1])) + 2
    return { role, assetId: role, maskId: role + '-mask', rootRadius: .014,
      motion: { id: role, name: info.label, polygon: [[left / 1280, top / 720], [right / 1280, top / 720], [right / 1280, bottom / 720], [left / 1280, bottom / 720]],
        anchor: [info.anchor[0] / 1280, info.anchor[1] / 720], action: 'horizontal', amplitude: 1.5 / 1280 * 100,
        period: 2, cycles: 5, subtitleId: 'technical-pose-clock', start: 0, direction: role === 'hair' ? -1 : 1,
        phaseOffset: role === 'hair' ? 0 : .25, contour: 'exact', occluded: false, replacementAssetId: '' } }
  }
  const pcmFile = path.join(dir, 'test-mixed-audio-10s-mono48k.f32le'), audioFile = path.join(dir, 'test-mixed-audio-10s-mono48k.wav')
  const audio = { assetId: 'existing-mixed-master-test-derivative', sha256: hash(fs.readFileSync(audioFile)), contract: 'final_narration',
    pcm: { sampleRate: 48000, sampleCount: 480000, sha256: hash(fs.readFileSync(pcmFile)) } }
  const key = { t: 0, x: .5, y: .5, scale: 1, rotation: 0, opacity: 100 }
  for (const [name, mouth, eyes, roles] of [['A-blink', false, true, []], ['B-three-poses', true, false, []],
    ['C-hair', false, false, ['hair']], ['D-shoulder', false, false, ['cloth']], ['E-combined', true, true, ['hair', 'cloth']]]) {
    const animation = { version: 1, states: [{ assetId: 'source', start: 0, end: 240 }], ambient: [], faces: [...(mouth ? structuredClone(faces) : []), ...(eyes ? [structuredClone(blink)] : [])] }
    if (roles.length) animation.regions = [{ sourceId: 'source', plateId: roles.length === 2 ? 'plate-both' : 'plate-' + roles[0], protectedBoxes,
      qualification: 'technical_fixture', evidenceSha256: approvalHash, regions: roles.map(region) }]
    const snapshot = { contract: 'air_motion_snapshot/v1', projectId: 'motion007r-local-character-test', scope: { kind: 'scene_excerpt', projectOrigin: null },
      aspect: '16:9', assets, cuts: [{ sceneId: 'source-video-test', cutId: name, start: 0, end: 10, assetId: 'source',
        motion: { source: 'image', fit: 'contain', direction: 'CTO local technical test; not dialogue lip sync',
          keys: [key, { ...key, t: 1, ...(name === 'E-combined' ? { x: .503, scale: 1.02 } : {}) }], effects: [], transition: 'cut' }, animation }],
      audio, sourceContracts: [] }
    const plan = await core.compileMotionPlan(snapshot)
    await core.validateMotionPlan(plan)
    fs.writeFileSync(path.join(out, 'plan-' + name + '.json'), JSON.stringify(plan, null, 2))
  }
  fs.writeFileSync(path.join(out, 'asset-map.json'), JSON.stringify(files, null, 2))
  fs.writeFileSync(path.join(out, 'test-schedule.json'), JSON.stringify({ pose_schedule: poses, seconds_per_pose: 1, blink_starts: blink.ranges,
    mouth_driver: 'explicit technical pose chart via existing expression patches; not audio', actual_lip_sync: false,
    production_approved: false, profile: '1920x1080/24 CFR; source1280x720 scaled1.5; E uses shared camera transform' }, null, 2))
  console.log('Canonical Core validated five character Plans; no dialogue fabricated')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
