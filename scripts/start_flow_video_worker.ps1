param(
    [string]$Workspace = (Split-Path -Parent $PSScriptRoot),
    [string]$ProjectRoot = $Workspace,
    [string]$EnvFile = '',
    [string]$PythonExe = 'python',
    [switch]$InstallStartup
)
$ErrorActionPreference = 'Stop'
$flowWorkspace = (Resolve-Path -LiteralPath $Workspace).Path
$flowProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
if (!(Test-Path -LiteralPath (Join-Path $flowWorkspace 'worker/flow_worker_service.py'))) { throw 'Flow worker source is missing.' }
$flowEnv = if ($EnvFile) { (Resolve-Path -LiteralPath $EnvFile).Path } else { Join-Path $flowProjectRoot '.env' }
if (!(Test-Path -LiteralPath $flowEnv)) { throw 'Worker environment file is missing.' }
$flowPython = (Get-Command $PythonExe).Source
$flowArguments = '-m worker.flow_worker_service --project-root "' + $flowProjectRoot + '" --env-file "' + $flowEnv + '"'
if ($InstallStartup) {
    $flowPythonWindowless = Join-Path (Split-Path -Parent $flowPython) 'pythonw.exe'
    if (!(Test-Path -LiteralPath $flowPythonWindowless)) { throw 'pythonw.exe is required for current-user startup.' }
    $flowStartup = Join-Path ([Environment]::GetFolderPath('Startup')) 'AIR Studio Flow Video Worker.lnk'
    $flowShell = New-Object -ComObject WScript.Shell
    $flowShortcut = $flowShell.CreateShortcut($flowStartup)
    if ((Test-Path -LiteralPath $flowStartup) -and $flowShortcut.Description -ne 'AIR Studio authorized Flow scene video queue') { throw 'An unrelated startup shortcut already uses this name.' }
    $flowShortcut.TargetPath = $flowPythonWindowless
    $flowShortcut.Arguments = $flowArguments
    $flowShortcut.WorkingDirectory = $flowWorkspace
    $flowShortcut.Description = 'AIR Studio authorized Flow scene video queue'
    $flowShortcut.Save()
    Write-Output 'Installed current-user Flow worker startup.'
}
$flowState = Join-Path $flowProjectRoot 'output/codex-local-console/scene-video-flow/worker.json'
if (Test-Path -LiteralPath $flowState) {
    $flowRecord = Get-Content -LiteralPath $flowState -Raw | ConvertFrom-Json
    if ($flowRecord.pid) {
        $flowExisting = Get-CimInstance Win32_Process -Filter ('ProcessId=' + [int]$flowRecord.pid) -ErrorAction SilentlyContinue
        if ($flowExisting -and $flowExisting.CommandLine -match 'worker\.flow_worker_service') { Write-Output ('Flow worker already running: ' + $flowRecord.pid); exit 0 }
    }
}
$flowLogs = Join-Path $flowWorkspace 'output/codex-local-console/scene-video-flow'
$flowStop = Join-Path $flowProjectRoot '.runtime/flow/worker.stop'
if (Test-Path -LiteralPath $flowStop) { Remove-Item -LiteralPath $flowStop }
New-Item -ItemType Directory -Path $flowLogs -Force | Out-Null
$flowProcess = Start-Process -FilePath $flowPython -ArgumentList $flowArguments -WorkingDirectory $flowWorkspace -WindowStyle Hidden -RedirectStandardOutput (Join-Path $flowLogs 'worker.stdout.log') -RedirectStandardError (Join-Path $flowLogs 'worker.stderr.log') -PassThru
Write-Output ('Started Flow scene video worker: ' + $flowProcess.Id)
