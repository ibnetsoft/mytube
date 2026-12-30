param([string]$ConfigPath,[string]$HomePath='G:\AIRStudio\WorkData\Productions\TravelLongform')
$ErrorActionPreference='Stop'
$RootPath=Split-Path -Parent $PSScriptRoot
if (!$ConfigPath) { $ConfigPath=Join-Path $RootPath 'auth-web\.env.local' }
$env:APP_ENV_PATH=(Resolve-Path -LiteralPath $ConfigPath).Path
$env:TRAVEL_PYTHON=(Get-Command python -ErrorAction Stop).Source
$env:TEMP='G:\AIRStudio\WorkData\Temp\User'
$env:TMP=$env:TEMP
$env:PYTHONUTF8='1'
$env:TRAVEL_HOME=$HomePath
$env:PYTHONDONTWRITEBYTECODE='1'
$NodePath=(Get-Command node -ErrorAction Stop).Source
$ScriptPath=Join-Path $PSScriptRoot 'travel_longform_worker.cjs'
New-Item -ItemType Directory -Path $HomePath -Force | Out-Null
$PidPath=Join-Path $HomePath 'worker.pid'
if(Test-Path -LiteralPath $PidPath){
    $Running=Get-CimInstance Win32_Process -Filter "ProcessId=$(Get-Content -LiteralPath $PidPath)" -ErrorAction SilentlyContinue
    if ($Running.CommandLine -like '*travel_longform_worker.cjs*') {Write-Output 'Travel worker already running.';return}
}
& $env:TRAVEL_PYTHON -B -c 'import cv2,av,numpy,scipy,requests,bs4,PIL'
if ($LASTEXITCODE) {throw 'Python media dependencies unavailable.'}
if (!(Test-Path -LiteralPath (Join-Path $RootPath 'auth-web\node_modules\ffmpeg-static\ffmpeg.exe'))){throw 'ffmpeg-static is missing in auth-web.'}
$Run=Start-Process -FilePath $NodePath -ArgumentList ('"'+$ScriptPath+'"') -WorkingDirectory $HomePath -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $HomePath 'worker.log') -RedirectStandardError (Join-Path $HomePath 'worker-error.log')
Set-Content -LiteralPath $PidPath -Value $Run.Id
Write-Output "Travel worker started ($($Run.Id))."
