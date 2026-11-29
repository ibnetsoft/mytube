const fs = require('node:fs')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const source = fs.readFileSync('worker/codex_console/management.js', 'utf8')
const start = source.indexOf('async function loadHistory()')
const end = source.indexOf('window.refreshManagement=', start)
async function scenario(kind) {
    let cleared = false
    const nodes = {
        'history-origin': { value: 'all' }, 'history-state': { value: 'all' }, 'history-search': { value: '' },
        'history-count': { textContent: 'previous list' }, 'storage-status': { textContent: 'Database 최근 조회 정상' },
        jobs: { replaceChildren() { cleared = true } }, 'history-next': { disabled: false },
    }
    const ctx = { URLSearchParams, Date, console, historyPage: 0, historyRevision: 0, historyLoading: false,
        historyLastSuccess: Date.now(), $: id => nodes[id], api: async () => { throw Object.assign(new Error('test error'), { kind }) } }
    vm.createContext(ctx)
    vm.runInContext(source.substring(start, end), ctx)
    await ctx.loadHistory()
    assert.equal(cleared, false, 'a failed refresh must preserve the displayed list')
    assert.equal(nodes['storage-status'].textContent, 'Database 최근 조회 정상', 'history failure must not overwrite an independently verified storage state')
    assert.match(nodes['history-count'].textContent, /조회 목록 유지/)
    assert.match(nodes['history-count'].textContent, kind === 'database_read' ? /Database 조회 실패/ : /웹·워커 연결 확인 필요/)
}
Promise.all([scenario('web_relay'), scenario('database_read')]).then(() => console.log('history UI failure classification and list preservation passed')).catch(error => { console.error(error); process.exitCode = 1 })
