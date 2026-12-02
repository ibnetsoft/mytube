param(
    [string]$Workspace = (Split-Path -Parent $PSScriptRoot),
    [string]$PythonExe = 'python',
    [string]$EnvFile = '',
    [string]$ScriptRoot = ''
)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path -LiteralPath $Workspace).Path
if (!(Test-Path -LiteralPath (Join-Path $taskRoot 'worker/scene_video_prompt_worker.py'))) { throw 'Prompt worker source is missing.' }
if (!$ScriptRoot) { $ScriptRoot = $taskRoot }
if ($EnvFile) { $env:AIR_WORKER_ENV_FILE = (Resolve-Path -LiteralPath $EnvFile).Path }
$taskLogs = Join-Path $taskRoot 'output/codex-local-console/scene-video-prompts'
New-Item -ItemType Directory -Path $taskLogs -Force | Out-Null
$taskState = Join-Path $taskLogs 'worker.json'
if (Test-Path -LiteralPath $taskState) {
    $taskRecord = Get-Content -LiteralPath $taskState -Raw | ConvertFrom-Json
    if ($taskRecord.status -ne 'stopped' -and $taskRecord.pid -and (Get-Process -Id $taskRecord.pid -ErrorAction SilentlyContinue)) {
        Write-Output ('Prompt worker already running: ' + $taskRecord.pid)
        exit 0
    }
}
$taskPython = (Get-Command $PythonExe).Source
$taskProcess = Start-Process -FilePath $taskPython -ArgumentList @('-m', 'worker.scene_video_prompt_worker', '--loop', '--script-root', ('"' + $ScriptRoot + '"')) -WorkingDirectory $taskRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskLogs 'worker.stdout.log') -RedirectStandardError (Join-Path $taskLogs 'worker.stderr.log') -PassThru
Write-Output ('Started scene video prompt worker: ' + $taskProcess.Id)
