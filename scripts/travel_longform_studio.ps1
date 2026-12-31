param(
    [ValidateSet('next','begin','record','published','hold','blocked','blog-next','blog-begin','blog-record','blog-published','blog-hold')]
    [string]$Action='next',
    [string]$JobId,
    [string]$ChannelId,
    [string]$VideoId,
    [string]$Visibility,
    [string]$BlogId,
    [string]$PostId,
    [string]$PostUrl,
    [string]$ConfigPath=$env:APP_ENV_PATH,
    [string]$HomePath='G:\AIRStudio\WorkData\Productions\TravelLongform'
)
$ErrorActionPreference='Stop'
if (!$ConfigPath) { $ConfigPath=Join-Path (Split-Path -Parent $PSScriptRoot) 'auth-web\.env.local' }
$env:APP_ENV_PATH=(Resolve-Path -LiteralPath $ConfigPath).Path
$env:TRAVEL_HOME=$HomePath
$env:TEMP='G:\AIRStudio\WorkData\Temp\User'
$env:TMP=$env:TEMP
$env:PYTHONDONTWRITEBYTECODE='1'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
if ($Action -eq 'next') {
    & (Join-Path $PSScriptRoot 'start_travel_longform_worker.ps1') -ConfigPath $env:APP_ENV_PATH -HomePath $HomePath | Out-Null
}
if ($Action -ne 'next' -and (!$JobId -or !$ChannelId)) { throw 'JobId and observed ChannelId required.' }
$Publisher=Join-Path $PSScriptRoot 'travel_longform_publish.cjs'
if ($Action.StartsWith('blog-')) {
    if ($Action -ne 'blog-next' -and (!$BlogId -or !$VideoId)) { throw 'BlogId and VideoId required.' }
    & node $Publisher $Action $JobId $ChannelId $VideoId $BlogId $PostId $PostUrl
} else {
    & node $Publisher $Action $JobId $ChannelId $VideoId $Visibility
}
if ($LASTEXITCODE) { throw 'Travel publication stopped. Do not send or retry the file.' }
