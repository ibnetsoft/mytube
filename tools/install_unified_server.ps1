param(
 [string]$SourceRoot=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path,
 [string]$WorkspaceRoot=$SourceRoot,
 [string]$Python=(Get-Command python.exe -ErrorAction Stop).Source,
 [string]$InstallDir=(Join-Path $env:LOCALAPPDATA 'AIRStudio\Server'),
 [string]$EnvFile,
 [int]$Port=3005,
 [int]$Parallel=4,
 [switch]$Connect,[switch]$AcceptUsers,[switch]$LegacyAE,[switch]$AirMotion,[switch]$ScriptServices,
 [switch]$AutoStart,[switch]$Start
)
$ErrorActionPreference='Stop'
$SourceRoot=(Resolve-Path -LiteralPath $SourceRoot).Path
$WorkspaceRoot=(Resolve-Path -LiteralPath $WorkspaceRoot).Path
$Python=(Resolve-Path -LiteralPath $Python).Path
if($Connect -and -not $EnvFile){throw 'Connected mode requires an explicit EnvFile.'}
if($EnvFile){$EnvFile=(Resolve-Path -LiteralPath $EnvFile).Path}
if($Parallel -lt 1 -or $Parallel -gt 16){throw 'Parallel must be between 1 and 16.'}
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$InstallDir=(Resolve-Path -LiteralPath $InstallDir).Path
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$exe=Join-Path $InstallDir 'AIRStudioServer.exe'
& $compiler /nologo /target:winexe /r:System.Web.Extensions.dll "/out:$exe" (Join-Path $SourceRoot 'tools\unified_server\Launcher.cs')
if($LASTEXITCODE -ne 0){throw 'Server launcher compilation failed.'}
$state=Join-Path $InstallDir 'state'
$config=@{workspace=$WorkspaceRoot;state_dir=$state;port=$Port;parallel=$Parallel;connect=[bool]$Connect;accept_users=[bool]$AcceptUsers;legacy_ae=[bool]$LegacyAE;air_motion=[bool]$AirMotion;script_services=[bool]$ScriptServices;log_file=(Join-Path $InstallDir 'server.log')}
if($EnvFile){$config.env_file=$EnvFile}
$configPath=Join-Path $InstallDir 'server.json'
$config | ConvertTo-Json | Set-Content -LiteralPath $configPath -Encoding utf8
@{python=$Python;source=$SourceRoot;server_config=$configPath}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $InstallDir 'launcher.json') -Encoding utf8
$shell=New-Object -ComObject WScript.Shell
$menu=Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\AIR Studio Server'
New-Item -ItemType Directory -Force -Path $menu | Out-Null
$shortcut=$shell.CreateShortcut((Join-Path $menu 'AIR Studio 작업 서버.lnk'));$shortcut.TargetPath=$exe;$shortcut.WorkingDirectory=$InstallDir;$shortcut.Save()
$url=Join-Path $menu '작업 현황.url';Set-Content -LiteralPath $url -Value "[InternetShortcut]`r`nURL=http://127.0.0.1:$Port/" -Encoding utf8
if($AutoStart){
 # At user logon: Adobe requires the interactive user's desktop, never SYSTEM.
 $who=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name
 $action=New-ScheduledTaskAction -Execute $exe -WorkingDirectory $InstallDir
 $trigger=New-ScheduledTaskTrigger -AtLogOn -User $who
 $principal=New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive -RunLevel Limited
 $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
 Register-ScheduledTask -TaskName 'AIR Studio Unified Server' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force|Out-Null
}
if($Start){Start-Process -FilePath $exe -WorkingDirectory $InstallDir -WindowStyle Hidden|Out-Null}
[pscustomobject]@{Program=$exe;Console="http://127.0.0.1:$Port/";Connected=[bool]$Connect;AutoStart=[bool]$AutoStart}
