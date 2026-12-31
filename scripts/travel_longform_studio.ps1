# Read-only health check. All delivery is handled by travel_longform_worker.cjs.
param(
    [ValidateSet('status')]
    [string]$Action='status',
    [string]$ConfigPath=$env:APP_ENV_PATH
)
$ErrorActionPreference='Stop'
if (!$ConfigPath) { $ConfigPath=Join-Path (Split-Path -Parent $PSScriptRoot) 'auth-web\.env.local' }
$env:APP_ENV_PATH=(Resolve-Path -LiteralPath $ConfigPath).Path
$env:TEMP='G:\AIRStudio\WorkData\Temp\User'
$env:TMP=$env:TEMP
$env:PYTHONDONTWRITEBYTECODE='1'
& node (Join-Path $PSScriptRoot 'travel_longform_api.cjs') status
if ($LASTEXITCODE) { throw 'Travel API status unavailable.' }
