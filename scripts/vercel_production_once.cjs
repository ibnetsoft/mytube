// Read-only unless --apply is supplied. Never builds a preview before production.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const { execFileSync } = require('node:child_process')
const PROJECT = 'prj_qOrtiqRQZdkcuOECm92LxtRQsMZo', TEAM = 'team_0t8PZz0wazvv7ojLDxGHYKEw'
const SCOPE = 'eclozers-projects', NAME = 'mytube'

function deploymentDecision(deployments, sha) {
    const matches = deployments.filter(d => d.name === NAME && d.target === 'production' && d.meta?.githubCommitSha === sha)
    const pending = matches.find(d => ['QUEUED', 'INITIALIZING', 'BUILDING'].includes(d.state || d.readyState))
    if (pending) return { action: 'wait', deploymentId: pending.id || pending.uid, url: pending.url }
    const ready = matches.find(d => (d.state || d.readyState) === 'READY')
    return ready ? { action: 'reuse', deploymentId: ready.id || ready.uid, url: ready.url } : { action: 'create' }
}

async function deployOnce({ sha, branch, apply, expectedProduction, list, project, create, lock }) {
    if (!/^[0-9a-f]{40}$/.test(sha)) throw Error('An immutable 40-character commit SHA is required')
    const release = apply ? lock() : () => {}
    try {
        const configuration = await project()
        if (configuration.id !== PROJECT || configuration.accountId !== TEAM || configuration.rootDirectory !== 'auth-web') throw Error('Vercel project/team/root mismatch')
        const decision = deploymentDecision(await list(sha), sha)
        if (decision.action !== 'create') return { ...decision, sourceCommit: sha, mutated: false }
        // main already has a Git automatic deployment. Do not race it with a second build.
        if (branch === configuration.link?.productionBranch) return { action: 'wait-for-git', sourceCommit: sha, mutated: false }
        if (!branch.startsWith('codex/')) throw Error('Manual production builds use an explicit codex/ branch')
        if (!apply) return { action: 'would-create-once', sourceCommit: sha, mutated: false }
        if (!expectedProduction || configuration.targets?.production?.id !== expectedProduction) throw Error('Production changed; review the current deployment before retrying')
        const deployment = await create({
            name: NAME, project: PROJECT, target: 'production',
            gitSource: { type: 'github', repoId: '1116701636', ref: sha },
            meta: { githubCommitSha: sha, githubCommitRef: branch },
        })
        if (!deployment.id) throw Error('No deployment ID returned; inspect existing deployments before retrying')
        return { action: 'created', deploymentId: deployment.id, sourceCommit: sha, mutated: true }
    } finally { release() }
}

function cliEntry() {
    const candidates = [process.env.VERCEL_CLI_PATH,
        ...String(process.env.PATH || '').split(path.delimiter).flatMap(dir => [
            path.join(dir, 'node_modules/vercel/dist/vc.js'), path.resolve(dir, '../lib/node_modules/vercel/dist/vc.js'),
        ])].filter(Boolean)
    const entry = candidates.find(file => fs.existsSync(file))
    if (!entry) throw Error('Set VERCEL_CLI_PATH to the installed Vercel dist/vc.js entry')
    return entry
}
function main() {
    const args = process.argv.slice(2), apply = args.includes('--apply')
    if (args.some((arg, i) => !['--apply', '--expected-production'].includes(arg) && args[i - 1] !== '--expected-production')) throw Error('Usage: node scripts/vercel_production_once.cjs [--apply --expected-production dpl_...]')
    const root = path.resolve(__dirname, '..')
    const git = (...params) => execFileSync('git', params, { cwd: root, encoding: 'utf8', windowsHide: true }).trim()
    const sha = git('rev-parse', 'HEAD'), branch = git('branch', '--show-current')
    if (git('status', '--porcelain', '--untracked-files=no')) throw Error('Commit reviewed source changes before checking/deploying')
    const common = path.resolve(root, git('rev-parse', '--git-common-dir'))
    const run = params => {
        const stdout = execFileSync(process.execPath, [cliEntry(), ...params, '--scope', SCOPE, '--non-interactive'], {
            cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000,
        })
        return JSON.parse(stdout)
    }
    return deployOnce({ sha, branch, apply, expectedProduction: args[args.indexOf('--expected-production') + 1],
        project: () => run(['api', `/v9/projects/${PROJECT}?teamId=${TEAM}`, '--method', 'GET', '--raw']),
        list: async commit => {
            const rows = []; let next
            for (let page = 0; page < 5; page++) {
                const result = run(['list', NAME, '--meta', `githubCommitSha=${commit}`, '--format', 'json', ...(next ? ['--next', String(next)] : [])])
                if (result.contextName !== SCOPE || !Array.isArray(result.deployments)) throw Error('Unexpected deployment list scope/result')
                rows.push(...result.deployments); next = result.pagination?.next
                if (!next) return rows
            }
            throw Error('Deployment history exceeded bounded lookup; review manually before building')
        },
        create: async body => {
            // The source commit must already be pushed; Git authentication stays server-side.
            git('fetch', '--quiet', 'origin', branch)
            if (git('rev-parse', 'FETCH_HEAD') !== sha) throw Error('Remote branch differs from reviewed source commit')
            const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'air-vercel-once-'))
            const file = path.join(temporary, 'request.json')
            try {
                fs.writeFileSync(file, JSON.stringify(body))
                return run(['api', `/v13/deployments?teamId=${TEAM}`, '--method', 'POST', '--input', file, '--raw'])
            } finally { fs.unlinkSync(file); fs.rmdirSync(temporary) }
        },
        lock: () => {
            const file = path.join(common, 'air-mytube-production.lock')
            // Exclusive across all worktrees. Never remove another process's lock automatically.
            let fd
            try { fd = fs.openSync(file, 'wx') } catch { throw Error('Another guarded production deployment holds the shared Git lock') }
            fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, sha, at: new Date().toISOString() }))
            return () => { fs.closeSync(fd); fs.unlinkSync(file) }
        },
    })
}
module.exports = { deploymentDecision, deployOnce }
if (require.main === module) main().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    // Do not dump API responses: project configuration can include private fields.
    console.error(error.message); process.exitCode = 1
})
