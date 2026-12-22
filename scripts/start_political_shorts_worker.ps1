$ErrorActionPreference='Stop'
$politicalRoot=Split-Path -Parent $PSScriptRoot
$politicalPython=(Get-Command python -ErrorAction Stop).Source
if(-not (Test-Path -LiteralPath (Join-Path $politicalRoot 'auth-web/node_modules/typescript/package.json'))){throw 'Run npm ci --prefix auth-web before starting the political news worker.'}
$politicalOutput=Join-Path $politicalRoot 'output/political-shorts'
New-Item -ItemType Directory -Path $politicalOutput -Force | Out-Null
$politicalPid=Join-Path $politicalOutput 'worker.pid'
if(Test-Path -LiteralPath $politicalPid){
 $politicalProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$(Get-Content -LiteralPath $politicalPid)" -ErrorAction SilentlyContinue
 if($politicalProcess.CommandLine -match 'worker.political_shorts_worker'){Write-Output 'Political Shorts worker already running.';exit 0}
}
$politicalStarted=Start-Process -FilePath $politicalPython -ArgumentList @('-X','utf8','-u','-m','worker.political_shorts_worker') -WorkingDirectory $politicalRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $politicalOutput 'worker.log') -RedirectStandardError (Join-Path $politicalOutput 'worker-error.log')
Set-Content -LiteralPath $politicalPid -Value $politicalStarted.Id
Write-Output "Started Political Shorts worker: $($politicalStarted.Id)"
