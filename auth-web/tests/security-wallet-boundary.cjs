const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function fixture(dbError = null) {
    const secret = 'synthetic-signing-material-never-used'
    const logs = [], writes = []
    const client = { from(table) {
        return {
            select() { return { eq() { return { maybeSingle: async () => ({ data: null }) } } } },
            insert(value) {
                writes.push({ table, value })
                return { select() { return { single: async () => ({
                    data: dbError ? null : { user_id: value.user_id, address: value.address, chain_id: value.chain_id }, error: dbError,
                }) } } }
            },
            upsert: async () => ({ error: null }),
            update() { return { eq: async () => ({ error: null }) } },
        }
    } }
    const source = fs.readFileSync('lib/walletStage1.ts', 'utf8')
    assert.match(source, /import 'server-only'/)
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
    const module = { exports: {} }
    const mocks = {
        'server-only': {},
        ethers: { Wallet: { createRandom: () => ({ address: 'public-test-address', privateKey: secret }) } },
        './supabaseAdmin': { supabaseAdmin: client },
    }
    new Function('require', 'module', 'exports', 'console', compiled)(name => {
        assert.ok(name in mocks, 'Unexpected dependency')
        return mocks[name]
    }, module, module.exports, { warn: (...args) => logs.push(args) })
    return { ...module.exports, logs, writes, secret }
}

test('wallet signing material persists only to the server store and never enters the public result', async () => {
    const f = fixture()
    const result = await f.ensureStage1WalletForUser('synthetic-user')
    assert.equal(f.writes.length, 1)
    assert.equal(f.writes[0].table, 'wallet_accounts')
    assert.equal(f.writes[0].value.private_key, f.secret)
    assert.deepEqual(result, { user_id: 'synthetic-user', address: 'public-test-address', chain_id: 1, created: true })
    assert.ok(!JSON.stringify(f.publicStage1Wallet(result)).includes(f.secret))
})

test('a reflected wallet insert error cannot leak signing material to hosted logs', async () => {
    const reflected = 'synthetic-signing-material-never-used'
    const f = fixture({ code: '23514', message: `rejected row ${reflected}`, details: reflected })
    assert.equal(await f.ensureStage1WalletForUser('synthetic-user'), null)
    assert.deepEqual(f.logs, [['[WalletStage1] ensure wallet skipped']])
    assert.ok(!JSON.stringify(f.logs).includes(reflected))
})
