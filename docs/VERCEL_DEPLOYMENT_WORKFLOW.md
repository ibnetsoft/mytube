# AIR Studio: one production build per reviewed commit

This workflow addresses observed Git automatic + manual duplicate builds. It is
prepared locally on 2026-12-21; operational adoption is reserved for
2026-12-22 00:49경 Asia/Seoul. Do not push/deploy this preparation early.

## Connected main path

Push the reviewed, current commit to `main` only within the authorized deployment
window. The connected Git project automatically builds production. Inspect that
exact SHA and wait for its result. Do not submit the same SHA through a second
manual/API deployment. A failed build is investigated before a deliberate retry.

## Work branch and manual path

`auth-web/vercel.json` disables automatic deployments for `codex/**` only. Other
branches, including `main`, retain their automatic deployment behavior. An
explicitly needed preview can still be created deliberately. Routine local build
validation must not create an otherwise unused remote preview.

From a clean, committed checkout:

```powershell
node scripts/vercel_production_once.cjs
```

The default is a read-only plan. It verifies the exact AIR Studio team/project/root,
queries deployment metadata for HEAD and returns `reuse`, `wait`, `wait-for-git`,
or `would-create-once`. READY preview deployments do not satisfy production.
`main` always waits for its Git deployment rather than racing it.

For an authorized manual deployment from a reviewed `codex/` branch, push the
branch at the authorized time, inspect current production and use its deployment
ID as the concurrency precondition:

```powershell
node scripts/vercel_production_once.cjs --apply --expected-production dpl_CURRENT
```

The helper acquires an exclusive lock in the common Git directory shared by all
worktrees, rechecks project and exact-SHA history, verifies that the pushed branch
matches HEAD, and requests at most one Git-sourced production deployment. It
never uses `--force`, changes paid build machines, promotes a preview with a
different environment, deletes deployments or disables logging. CLI auth and
server-side Git auth remain established credentials; no token is saved to source.
The `--apply` path must not be run during this advance preparation.

A deployment request is not delivery. Check READY, the domain's actual serving
deployment, source SHA, relevant authenticated behavior and worker adoption
separately. A returned `reuse` can refer to an existing staged/older deployment;
it does not claim the domain has switched. Review environment/configuration
changes separately before reuse. Explicit environment-only rebuilds need their
own reviewed reason rather than bypassing the source guard by default.

The common Git lock protects this helper, not every external API client. Git
branch policy plus using one workflow are both needed. A crashed helper can
leave a lock; inspect its PID and existing remote deployment before removing it.
Do not automatically expire a lock or blindly retry an ambiguous API result.

## Evidence

The observed duplicate production SHA `ad318950...` had both a Git `main`
deployment (`dpl_H1fWXopmydaqNvV7VaA1PJdd6S56`) and a second explicit deployment
(`dpl_GXcbYLzBxyXdjBgBDuLZcm7Kn2jG`). Another SHA `efe5d22b...` had a Git work
branch preview followed by a separate production build. This policy addresses
those paths; it does not assert every preview was unnecessary.

Git branch configuration: [Vercel documentation](https://vercel.com/docs/project-configuration/git-configuration).
