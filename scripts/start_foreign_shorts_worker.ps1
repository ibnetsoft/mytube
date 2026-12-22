$ErrorActionPreference='Stop'
$foreignRoot=Split-Path -Parent $PSScriptRoot
$foreignPython=(Get-Command python -ErrorAction Stop).Source
if(-not (Test-Path -LiteralPath (Join-Path $foreignRoot 'auth-web/node_modules/typescript/package.json'))){throw 'Run npm ci --prefix auth-web in this checkout before starting the Foreign Shorts worker.'}
$foreignOutput=Join-Path $foreignRoot 'output/foreign-shorts'
New-Item -ItemType Directory -Path $foreignOutput -Force | Out-Null
$foreignPid=Join-Path $foreignOutput 'worker.pid'
if(Test-Path -LiteralPath $foreignPid){
    $foreignProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$(Get-Content -LiteralPath $foreignPid)" -ErrorAction SilentlyContinue
    if($foreignProcess.CommandLine -match 'worker.foreign_shorts_worker'){Write-Output 'Foreign Shorts worker already running.';exit 0}
}
$foreignStarted=Start-Process -FilePath $foreignPython -ArgumentList @('-X','utf8','-u','-m','worker.foreign_shorts_worker') -WorkingDirectory $foreignRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $foreignOutput 'worker.log') -RedirectStandardError (Join-Path $foreignOutput 'worker-error.log')
Set-Content -LiteralPath $foreignPid -Value $foreignStarted.Id
Write-Output "Started Foreign Shorts worker: $($foreignStarted.Id)"
