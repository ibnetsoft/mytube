$ErrorActionPreference='Stop'
$newsLongformRoot=Split-Path -Parent $PSScriptRoot
$newsLongformPython=(Get-Command python -ErrorAction Stop).Source
if(-not (Test-Path -LiteralPath (Join-Path $newsLongformRoot 'auth-web/node_modules/typescript/package.json'))){throw 'Run npm ci --prefix auth-web before starting the newsLongform news worker.'}
$newsLongformOutput='G:\WorkData\TestOutputs\AIRStudioNews'
New-Item -ItemType Directory -Path $newsLongformOutput -Force | Out-Null
$newsLongformPid=Join-Path $newsLongformOutput 'worker.pid'
if(Test-Path -LiteralPath $newsLongformPid){
 $newsLongformProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$(Get-Content -LiteralPath $newsLongformPid)" -ErrorAction SilentlyContinue
 if($newsLongformProcess.CommandLine -match 'worker.news_longform_worker'){Write-Output 'News Longform worker already running.';exit 0}
}
$newsLongformStarted=Start-Process -FilePath $newsLongformPython -ArgumentList @('-X','utf8','-u','-m','worker.news_longform_worker','--home',$newsLongformOutput) -WorkingDirectory $newsLongformRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $newsLongformOutput 'worker.log') -RedirectStandardError (Join-Path $newsLongformOutput 'worker-error.log')
Set-Content -LiteralPath $newsLongformPid -Value $newsLongformStarted.Id
Write-Output "Started News Longform worker: $($newsLongformStarted.Id)"
