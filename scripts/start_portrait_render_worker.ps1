param([string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$qaRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
$qaConfig = Join-Path $qaRoot 'auth-web/.env.local'
if (-not (Test-Path -LiteralPath $qaConfig)) { throw 'Configure this source worker through its existing auth-web/.env.local first.' }
$qaLogRoot = Join-Path $qaRoot 'output/portrait-render-worker'
New-Item -ItemType Directory -Path $qaLogRoot -Force | Out-Null
$qaPython = (Get-Command python.exe -ErrorAction Stop).Source
$qaProcessFile = Join-Path $qaLogRoot 'process.json'
if (Test-Path -LiteralPath $qaProcessFile) {
    $qaPrior = Get-Content -LiteralPath $qaProcessFile -Raw | ConvertFrom-Json
    if ($qaPrior.source_root -eq $qaRoot) {
        $qaRunning = Get-CimInstance Win32_Process -Filter "ProcessId = $($qaPrior.pid)" -ErrorAction SilentlyContinue
        if ($qaRunning -and $qaRunning.CommandLine -match 'worker[/\\]remote_render_source\.py') {
            Write-Output "Portrait source renderer already running as PID $($qaPrior.pid)."
            return
        }
    }
}
$env:AIR_WORKER_ENV_FILE = $qaConfig
$env:AIRWORKER_PROJECT_ROOT = $qaRoot
$env:REMOTE_RENDER_MODES = 'gcs_portrait_v1'
$env:REMOTE_RENDER_WORKER_ID = 'portrait-source-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
$env:REMOTE_RENDER_POLL_INTERVAL = '5'
$env:REMOTE_RENDER_MAX_CONCURRENT_JOBS = '1'
$qaProcess = Start-Process -FilePath $qaPython -ArgumentList @('-u', 'worker/remote_render_source.py') -WorkingDirectory $qaRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $qaLogRoot 'stdout.log') -RedirectStandardError (Join-Path $qaLogRoot 'stderr.log') -PassThru
@{ pid=$qaProcess.Id; modes=$env:REMOTE_RENDER_MODES; source_root=$qaRoot; started_at=(Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $qaLogRoot 'process.json') -Encoding utf8
Write-Output "Started portrait source renderer PID $($qaProcess.Id). Existing gcs_api workers and longform queues were not changed."
