const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
const load = require('./load-ts-module.cjs')
// Component handlers run against hook state and a fake transport; no browser,
// production DB, shopping site or generation provider is contacted.
function form() {
    const slots = [], requests = []; let cursor = 0, tree
    const react = {
        useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value; return [slots[i], v => slots[i] = typeof v === 'function' ? v(slots[i]) : v] },
        useRef(value) { const i = cursor++; if (!(i in slots)) slots[i] = { current: value }; return slots[i] },
        useCallback: fn => fn, useEffect() {},
    }
    const exported = {}, fetch = async (url, options = {}) => {
        if (options.method === 'POST') {
            const payload = load('lib/topicSubmission.ts').validateTopicSubmission(JSON.parse(options.body))
            requests.push({ url, payload, headers: options.headers })
            return { ok: true, json: async () => ({ id: 'fixture' }) }
        }
        return { ok: true, json: async () => ({ items: [], categories: [] }) }
    }
    const compiled = ts.transpileModule(fs.readFileSync('components/TopicSubmissionPanel.tsx', 'utf8'), {
        compilerOptions: { module: 1, target: 9, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText
    new Function('exports', 'require', 'fetch', 'FormData', compiled)(exported, id => {
        if (id === 'react') return react
        if (id === 'react/jsx-runtime') return require(id)
        if (id.endsWith('topicUiText')) return { topicUiText: (_locale, text) => text }
        if (id.endsWith('stdShortsProduction')) return load('lib/stdShortsProduction.ts')
        if (id.endsWith('shortsResources')) return load('lib/shortsResources.ts')
        if (id.endsWith('ShoppingShortsPlanner')) return { __esModule:true, default:function ShoppingShortsPlanner(){} }
        if (id.endsWith('ShoppingShortsStudio')) return { __esModule:true, default:function ShoppingShortsStudio(){} }
        return { __esModule: true, default: () => null }
    }, fetch, class { constructor(form) { this.entries = () => Object.entries(form.fields)[Symbol.iterator]() } })
    function render() { cursor = 0; tree = exported.default({ headers: { Authorization: 'fixture' } }); return tree }
    function descendants(node) { return !node || typeof node !== 'object' ? [] : [node, ...[node.props?.children].flat(Infinity).flatMap(child => descendants(child))] }
    const nodes = () => descendants(tree)
    function mode(value) { nodes().find(n => n.type === 'select' && n.props['aria-label'] === '토픽 영상 모드').props.onChange({ target: { value } }); render() }
    render()
    return { mode, render, nodes, requests, submit: fields => {
        const current = nodes().find(n => n.type === 'form'), fake = { fields, reset() { this.resetCalled = true } }
        return current.props.onSubmit({ preventDefault() {}, currentTarget: fake }).then(() => ({ fake, tree: render() }))
    } }
}
const fields = { title: '책상 정리 상품', story: '사용자가 입력한 상품 소개', category: '이야기', language: 'ko', production_mode: 'standard',
    setting_country: '한국', era_region: '현대', image_style: 'realistic', target_seconds: '35', shorts_structure: 'problem_solution' }

test('shopping Shorts uses its automatic studio and other modes keep their original form', () => {
    const f = form(), names = () => f.nodes().filter(n => n.props?.name).map(n => n.props.name).sort()
    assert(names().includes('duration_minutes'))
    f.mode('shorts'); const ordinary = names()
    f.mode('shopping_shorts')
    assert(f.nodes().some(n=>n.type?.name==='ShoppingShortsStudio'))
    assert(!f.nodes().some(n=>n.type==='form'))
    assert(!names().includes('shorts_structure'))
    assert(ordinary.includes('shorts_structure'))
    f.mode('shorts'); assert(!names().includes('product_url'))
    f.mode('longform'); assert(names().includes('duration_minutes')); assert(!names().includes('target_seconds'))
})
test('ordinary Shorts and longform submissions retain their previous payloads', async () => {
    for (const mode of ['shorts', 'longform']) {
        const f = form(); f.mode(mode)
        await f.submit({ ...fields, duration_minutes: '15' })
        const payload = f.requests[0].payload
        assert.equal('product_url' in payload, false); assert.equal('content_type' in payload, false);assert.equal('shopping_asset_selection' in payload,false)
        if (mode === 'shorts') assert.equal(payload.duration_seconds, 35)
        else { assert.equal(payload.duration_minutes, 15); assert.equal('output_format' in payload, false) }
    }
})

test('all downloaded resource categories submit their selected source through the real form validator', async () => {
    const catalog = require('../lib/shortsResourceCatalog.json')
    for (const item of catalog.categories) {
        const f = form(); f.mode('shorts')
        const select = f.nodes().find(n => n.props['aria-label'] === '쇼츠 생성 카테고리')
        assert(select)
        select.props.onChange({ target:{ value:item.id } }); f.render()
        assert(f.nodes().some(n=>n.type==='input'&&n.props.name==='image_style'&&n.props.value===item.image_style))
        await f.submit({ ...fields, shorts_structure:item.structure })
        const payload=f.requests[0].payload
        assert.deepEqual(payload.shorts_resource,{version:1,category_id:item.id,source_sha256:item.source_sha256})
        assert.equal(payload.image_style,item.image_style)
        assert.equal(payload.output_format.aspect_ratio,'9:16')
        assert.equal(payload.language,'ko')
    }
})
