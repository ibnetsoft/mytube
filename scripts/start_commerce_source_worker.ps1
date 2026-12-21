param(
    [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot),
    [string]$AdditionalEnvFile = '',
    [switch]$InstallStartup
)
$ErrorActionPreference = 'Stop'
$commerceRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
$commerceEnv = Join-Path $commerceRoot 'auth-web/.env.local'
if (!(Test-Path -LiteralPath $commerceEnv)) { throw 'Configure the existing AIR web worker environment first.' }
$commerceNode = (Get-Command node.exe).Source
$commerceArguments = ''
if ($AdditionalEnvFile) {
    $commerceExtra = (Resolve-Path -LiteralPath $AdditionalEnvFile).Path
    $commerceArguments = '--env-file="' + $commerceExtra + '" '
}
$commerceArguments += '--env-file="' + $commerceEnv + '"'
$commerceArguments += ' "' + (Join-Path $commerceRoot 'scripts/commerce_product_source_worker.cjs') + '"'
$commerceLogs = Join-Path $commerceRoot '.runtime/commerce-source-worker'
New-Item -ItemType Directory -Path $commerceLogs -Force | Out-Null
if ($InstallStartup) {
    $commerceLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'AIR Studio Public Product Source Worker.lnk'
    $commerceShell = New-Object -ComObject WScript.Shell
    $commerceShortcut = $commerceShell.CreateShortcut($commerceLink)
    if ((Test-Path -LiteralPath $commerceLink) -and $commerceShortcut.Description -ne 'AIR Studio public product acquisition only') { throw 'An unrelated startup shortcut uses this name.' }
    $commerceShortcut.TargetPath = (Get-Command powershell.exe).Source
    $commerceShortcut.Arguments = '-NoProfile -WindowStyle Hidden -Command "& ''' + $commerceNode + ''' ' + $commerceArguments.Replace('"', '''') + ' >> ''' + (Join-Path $commerceLogs 'stdout.log') + ''' 2>> ''' + (Join-Path $commerceLogs 'stderr.log') + '''"'
    $commerceShortcut.WorkingDirectory = $commerceRoot
    $commerceShortcut.WindowStyle = 7
    $commerceShortcut.Description = 'AIR Studio public product acquisition only'
    $commerceShortcut.Save()
}
$commerceProcess = Start-Process -FilePath $commerceNode -ArgumentList $commerceArguments -WorkingDirectory $commerceRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $commerceLogs 'stdout.log') -RedirectStandardError (Join-Path $commerceLogs 'stderr.log') -PassThru
Write-Output ('Public product source worker process: ' + $commerceProcess.Id)
