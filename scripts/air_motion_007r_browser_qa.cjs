/* Compare the real Worker with the same browser Canvas; stream small ROI grids. */
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..'), web = path.join(root, 'auth-web')
const req = require('node:module').createRequire(path.join(web, 'package.json'))
const load = require('../auth-web/tests/load-ts-module.cjs'), core = load(path.join(web, 'lib/airMotionPlan.ts'))
const { regionPoint } = load(path.join(web, 'lib/airMotionRegions.ts'))
const rois = {
  mouth: { box: [585, 345, 724, 443], grid: [48, 24] }, eyes: { box: [480, 200, 800, 284], grid: [64, 18] },
  hair: { box: [420, 330, 497, 447], grid: [32, 48] }, cloth: { box: [790, 540, 915, 616], grid: [40, 24] },
  hair_root: { box: [448, 350, 458, 360], grid: [10, 10] }, cloth_root: { box: [813, 565, 823, 575], grid: [10, 10] },
  cheek: { box: [535, 285, 590, 340], grid: [16, 16] }, jaw: { box: [525, 444, 745, 483], grid: [44, 8] },
  hand: { box: [190, 545, 440, 665], grid: [32, 16] }, book: { box: [500, 635, 900, 700], grid: [40, 12] },
}
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
async function main() {
  const out = path.resolve(process.argv[2]), files = read(path.join(out, 'asset-map.json'))
  const bundle = await req('esbuild').build({ stdin: { resolveDir: web,
    contents: "import {createMotionCanvasRenderer} from './lib/airMotionCanvas';import {sha256} from './lib/airMotionPlan';window.qa={createMotionCanvasRenderer,sha256};" },
    bundle: true, write: false, platform: 'browser', format: 'iife', define: { 'process.env.NODE_ENV': '"production"' } })
  const browser = await req('@playwright/test').chromium.launch({ headless: true, channel: 'chrome' }), results = {}
  try {
    const page = await browser.newPage()
    await page.route('**/*', route => {
      const u = new URL(route.request().url())
      if (u.origin !== 'http://localhost:43207') return route.abort()
      if (u.pathname.startsWith('/asset/')) {
        const id = decodeURIComponent(u.pathname.slice(7))
        return files[id] ? route.fulfill({ body: fs.readFileSync(files[id]), contentType: 'application/octet-stream' }) : route.fulfill({ status: 404 })
      }
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Owned local character QA</title>' })
    })
    await page.goto('http://localhost:43207'); await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const scratch = path.join(out, 'worker-home/temp/air-motion')
    for (const name of ['A-blink', 'B-three-poses', 'C-hair', 'D-shoulder', 'E-combined']) {
      const plan = read(path.join(out, 'plan-' + name + '.json'))
      const job = read(path.join(out, 'job-' + name + '.json'))
      const folder = fs.readdirSync(scratch).map(p => path.join(scratch, p)).find(p => fs.existsSync(path.join(p, 'receipt.json')) && read(path.join(p, 'receipt.json')).plan_sha256 === plan.planHash)
      assert(folder)
      const stats = read(path.join(folder, 'render-result.json')).stats
      const staticPlan = await core.compileMotionPlan({ contract: 'air_motion_snapshot/v1', projectId: plan.projectId, scope: plan.scope, aspect: '16:9', assets: plan.assets,
        cuts: plan.cuts.map(c => { const { animation, ...rest } = c; return rest }), audio: plan.audio, sourceContracts: plan.sourceContracts })
      for (const p of plan.cuts[0].animation.regions || []) for (const [i, r] of p.regions.entries()) {
        const a = [r.motion.anchor[0] * 1280, r.motion.anchor[1] * 720]
        for (let f = 0; f <= 240; f++) assert.deepEqual(regionPoint(p, i, a, f / 24, [1280, 720]), a)
      }
      await page.evaluate(async ({ plan, staticPlan, rois }) => {
        const get = a => fetch('/asset/' + encodeURIComponent(a.id)).then(r => r.arrayBuffer()).then(b => new Uint8Array(b))
        window.activeRenderer = await window.qa.createMotionCanvasRenderer(plan, get)
        window.staticRenderer = await window.qa.createMotionCanvasRenderer(staticPlan, get)
        window.rois = rois
      }, { plan, staticPlan, rois })
      const lines = [], hashes = {}, states = {}
      for (let start = 0; start < 240; start += 12) {
        const chunk = await page.evaluate(async ({ start, sampled }) => {
          const rows = [], r = window.activeRenderer, baseline = window.staticRenderer
          function sample(canvas, rect, grid) {
            const [x, y, w, h] = rect, [gw, gh] = grid, data = canvas.getContext('2d').getImageData(x, y, w, h).data
            const answer = new Uint8Array(gw * gh * 3)
            for (let py = 0; py < gh; py++) for (let px = 0; px < gw; px++) {
              const sx = Math.min(w - 1, Math.round((px + .5) / gw * (w - 1))), sy = Math.min(h - 1, Math.round((py + .5) / gh * (h - 1)))
              const k = (sy * w + sx) * 4, j = (py * gw + px) * 3
              answer[j] = data[k]; answer[j + 1] = data[k + 1]; answer[j + 2] = data[k + 2]
            }
            return btoa(String.fromCharCode(...answer))
          }
          for (let i = start; i < start + 12; i++) {
            const state = await r.drawFrame(i); await baseline.drawFrame(i)
            const { camera, fit } = state.geometry, probes = {}
            for (const [id, { box, grid }] of Object.entries(window.rois)) {
              const left = Math.floor((box[0] - camera.x * 1280) * fit + 960), top = Math.floor((box[1] - camera.y * 720) * fit + 540)
              const right = Math.ceil((box[2] - camera.x * 1280) * fit + 960), bottom = Math.ceil((box[3] - camera.y * 720) * fit + 540)
              const rect = [left, top, right - left, bottom - top]
              probes[id] = { rect, grid, expected: sample(r.canvas, rect, grid), static: sample(baseline.canvas, rect, grid) }
            }
            const row = { frame: i, probes, camera: state.geometry.camera, fit: state.geometry.fit }
            if (sampled.includes(i)) { row.hash = await window.qa.sha256(r.canvas.getContext('2d').getImageData(0, 0, 1920, 1080).data); row.state = state }
            rows.push(row)
          }
          return rows
        }, { start, sampled: Object.keys(stats.frameHashes).map(Number) })
        for (const row of chunk) { if (row.hash) { hashes[row.frame] = row.hash; states[row.frame] = row.state }; lines.push(JSON.stringify(row)) }
      }
      assert.deepEqual(hashes, stats.frameHashes); assert.deepEqual(states, stats.frameStates)
      fs.writeFileSync(path.join(out, 'expected-' + name + '.jsonl.gz'), zlib.gzipSync(lines.join('\n')))
      await page.evaluate(() => { window.activeRenderer.dispose(); window.staticRenderer.dispose() })
      results[name] = { frames: 240, exact_browser_headless_sample_frames: Object.keys(hashes).map(Number), hashes, roots_pinned_all_frames: true,
        source_camera: name === 'E-combined' ? 'shared 1.00→1.02 zoom / x0.500→0.503' : 'fixed', worker_job_id: job.job_id, scratch: folder }
      console.log(name, 'browser/headless sample equality and 240 ROI references PASS')
    }
  } finally { await browser.close() }
  fs.writeFileSync(path.join(out, 'browser-evidence.json'), JSON.stringify(results, null, 2))
}
main().catch(error => { console.error(error); process.exitCode = 1 })
