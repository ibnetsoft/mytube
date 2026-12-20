param([string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot), [switch]$InstallStartup)
$ErrorActionPreference = 'Stop'
$shoppingRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
$shoppingEnv = Join-Path $shoppingRoot 'auth-web/.env.local'
if (!(Test-Path -LiteralPath $shoppingEnv)) { throw 'Configure the existing source-worker environment first.' }
if (Test-Path -LiteralPath (Join-Path $shoppingRoot '.runtime/flow/worker.stop')) { throw 'Flow worker stop flag remains active; no worker was started.' }
$shoppingPython = (Get-Command python.exe).Source
$shoppingArguments = '-m worker.flow_worker_service --apparel-only --project-root "' + $shoppingRoot + '" --env-file "' + $shoppingEnv + '"'
if ($InstallStartup) {
    $shoppingWindowless = Join-Path (Split-Path -Parent $shoppingPython) 'pythonw.exe'
    if (!(Test-Path -LiteralPath $shoppingWindowless)) { throw 'pythonw.exe is required for current-user startup.' }
    $shoppingLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'AIR Studio Shopping Video Worker.lnk'
    $shoppingShell = New-Object -ComObject WScript.Shell
    $shoppingShortcut = $shoppingShell.CreateShortcut($shoppingLink)
    if ((Test-Path -LiteralPath $shoppingLink) -and $shoppingShortcut.Description -ne 'AIR Studio new apparel requests only') { throw 'An unrelated startup shortcut uses this name.' }
    $shoppingShortcut.TargetPath = $shoppingWindowless
    $shoppingShortcut.Arguments = $shoppingArguments
    $shoppingShortcut.WorkingDirectory = $shoppingRoot
    $shoppingShortcut.Description = 'AIR Studio new apparel requests only'
    $shoppingShortcut.Save()
}
$shoppingLogs = Join-Path $shoppingRoot 'output/codex-local-console/scene-video-shopping-flow'
$shoppingState = Join-Path $shoppingLogs 'worker.json'
if (Test-Path -LiteralPath $shoppingState) {
    $shoppingRecord = Get-Content -LiteralPath $shoppingState -Raw | ConvertFrom-Json
    if ($shoppingRecord.pid) {
        $shoppingExisting = Get-CimInstance Win32_Process -Filter ('ProcessId=' + [int]$shoppingRecord.pid) -ErrorAction SilentlyContinue
        if ($shoppingExisting -and $shoppingExisting.CommandLine -match 'worker\.flow_worker_service.*--apparel-only') {
            Write-Output ('Shopping worker already running: ' + $shoppingRecord.pid)
            return
        }
    }
}
New-Item -ItemType Directory -Path $shoppingLogs -Force | Out-Null
if (!(Test-Path -LiteralPath (Join-Path $shoppingRoot '.runtime/flow/runtime.json'))) {
    & $shoppingPython (Join-Path $shoppingRoot 'scripts/prepare_flow_runtime.py')
    if ($LASTEXITCODE -ne 0) { throw 'Shopping Flow browser runtime preparation failed.' }
}
& $shoppingPython (Join-Path $shoppingRoot 'scripts/prepare_shopping_motion_runtime.py')
if ($LASTEXITCODE -ne 0) { throw 'Shopping landmark runtime preparation failed.' }
$shoppingProcess = Start-Process -FilePath $shoppingPython -ArgumentList $shoppingArguments -WorkingDirectory $shoppingRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $shoppingLogs 'stdout.log') -RedirectStandardError (Join-Path $shoppingLogs 'stderr.log') -PassThru
Write-Output ('Started new-apparel-only video worker: ' + $shoppingProcess.Id)
