const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..'), load = require('../auth-web/tests/load-ts-module.cjs')
const { regionPoint } = load(path.join(root, 'auth-web/lib/airMotionRegions.ts'))
const out = path.resolve(process.argv[2]), read = name => JSON.parse(fs.readFileSync(path.join(out, name), 'utf8'))
const media = read('media-qa.json'), result = {}
for (const name of ['C-hair', 'D-shoulder', 'E-combined']) {
  const plan = read('plan-' + name + '.json'), rows = []
  for (const p of plan.cuts[0].animation.regions) for (const [i, r] of p.regions.entries()) {
    const anchor = [r.motion.anchor[0] * 1280, r.motion.anchor[1] * 720]
    const tip = r.motion.polygon.map(v => [v[0] * 1280, v[1] * 720]).sort((a, b) => Math.hypot(...b.map((v, j) => v - anchor[j])) - Math.hypot(...a.map((v, j) => v - anchor[j])))[0]
    for (let frame = 0; frame <= 240; frame++) assert.deepEqual(regionPoint(p, i, anchor, frame / 24, [1280, 720]), anchor)
    const points = [2, 4, 6, 8].map(t => regionPoint(p, i, tip, t, [1280, 720]))
    for (const v of points) assert(Math.hypot(...v.map((n, j) => n - points[0][j])) < 1e-10)
    assert.deepEqual(regionPoint(p, i, tip, 0, [1280, 720]), tip)
    assert.deepEqual(regionPoint(p, i, tip, 10, [1280, 720]), tip)
    const adjacent = media[name].cycle_boundary[r.role].cycle_boundary_adjacent_mae
    // Screening threshold on decoded 8-bit ROI grids; does not replace visual review.
    assert(Math.max(...adjacent) < 2)
    rows.push({ role: r.role, pinned_root_samples: 241, interior_cycles_equal: true, source_start_end_equal: true,
      decoded_cycle_boundary_max_adjacent_mae: Math.max(...adjacent), screening_limit: 2 })
  }
  for (const key of ['hair_root', 'cloth_root', 'cheek', 'jaw', 'hand', 'book']) assert.equal(media[name].canvas_vs_static_max_roi_mae[key], 0)
  result[name] = rows
}
fs.writeFileSync(path.join(out, 'geometry-qa.json'), JSON.stringify(result, null, 2))
console.log('PASS pinned roots, source cycle closure, decoded loop screening and protected ROI invariance')
