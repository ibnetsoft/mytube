param(
    [Parameter(Mandatory=$true)][string]$NewInstaller,
    [Parameter(Mandatory=$true)][string]$PreviousInstaller,
    [Parameter(Mandatory=$true)][string]$TestDirectory,
    [Parameter(Mandatory=$true)][string]$EvidenceDirectory,
    [string]$NewVersion='0.0.8.8',
    [string]$PreviousVersion='0.0.8.7',
    [string]$RegistrationFile,
    [string]$InstallerManifest,
    [string]$ScopePython='python'
)
$ErrorActionPreference = 'Stop'
function Get-IsolatedSHA256([string]$Path) {
    # Windows PowerShell may inherit a PS7-only PSModulePath from the controller.
    # Keep the same SHA256 assertion without relying on cmdlet auto-discovery.
    $stream = [IO.File]::OpenRead($Path)
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-','') }
    finally { $algorithm.Dispose(); $stream.Dispose() }
}
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$allowed = [IO.Path]::GetFullPath((Join-Path $workspace 'output')) + [IO.Path]::DirectorySeparatorChar
$target = [IO.Path]::GetFullPath($TestDirectory)
$evidence = [IO.Path]::GetFullPath($EvidenceDirectory)
if (-not $evidence.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase)) { throw 'Owned evidence path required' }
$scopeArgs=@((Join-Path $PSScriptRoot 'air_worker_isolated_scope.py'),'--install',$target)
if ($RegistrationFile) { $scopeArgs+=@('--registration',$RegistrationFile) }
& $ScopePython @scopeArgs
if ($LASTEXITCODE -ne 0) { throw 'Private installation scope validation failed' }
foreach ($installer in @($NewInstaller,$PreviousInstaller)) {
    $file = [IO.Path]::GetFullPath($installer)
    $ownedInstaller = $file.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase)
    if (-not $ownedInstaller -and $InstallerManifest) {
        $manifestPath=[IO.Path]::GetFullPath($InstallerManifest)
        if (-not $manifestPath.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase)) { throw 'Installer ownership manifest must be in checkout output' }
        $manifest=Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
        if ($manifest.contract -ne 'air_worker_isolated_installers/v1' -or $manifest.distribution_allowed -ne $false) { throw 'Invalid test installer manifest' }
        $match=@($manifest.files | Where-Object { [IO.Path]::GetFullPath($_.path) -eq $file })
        if ($match.Count -eq 1 -and (Get-IsolatedSHA256 $file) -eq $match[0].sha256) { $ownedInstaller=$true }
    }
    if (-not $ownedInstaller -or [IO.Path]::GetFileName($file) -notlike 'AIRWorker-Isolated-008A-TEST-ONLY-*.exe') {
        throw 'Only private test installers in this checkout output are permitted'
    }
}
$marker = Join-Path $target 'isolated-package.json'
if (-not (Test-Path -LiteralPath $marker)) { throw 'Existing marked test installation required' }
$data = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
if ($data.distribution_allowed -ne $false -or $data.contract -ne 'air_worker_isolated_package/v1') { throw 'Not an isolated test installation' }
$live = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'AIRWorker.exe' -and $_.ExecutablePath -eq (Join-Path $target 'AIRWorker.exe') })
if ($live.Count) { throw 'Stop the owned test Manager before installer cycle QA' }
if (Test-Path -LiteralPath $evidence) { throw 'Use a new evidence directory' }
New-Item -ItemType Directory -Path $evidence | Out-Null
$settings = Join-Path $target 'isolated-data/config/worker_settings.json'
$before = Get-IsolatedSHA256 $settings
$preservedState=@{}
foreach ($statePath in @($settings,(Join-Path $target 'isolated-data/state/local_api_token.dpapi'))) {
    if (Test-Path -LiteralPath $statePath) { $preservedState[$statePath]=Get-IsolatedSHA256 $statePath }
}
$results = @()
try {
    foreach ($step in @(
        @{name='upgrade';installer=$NewInstaller;version=$NewVersion},
        @{name='rollback';installer=$PreviousInstaller;version=$PreviousVersion},
        @{name='restore-current';installer=$NewInstaller;version=$NewVersion}
    )) {
        $log = Join-Path $evidence ($step.name + '.log')
        $args = @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/NOICONS',('/DIR="' + $target + '"'),('/LOG="' + $log + '"'))
        $setup = Start-Process -FilePath $step.installer -ArgumentList $args -WindowStyle Hidden -Wait -PassThru
        if ($setup.ExitCode -ne 0) { throw "Installer failed: $($step.name), exit=$($setup.ExitCode)" }
        $actual = (Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json).version
        if ($actual -ne $step.version) { throw "Installed version mismatch: $actual" }
        $after = Get-IsolatedSHA256 $settings
        if ($after -ne $before) { throw 'Existing isolated settings changed' }
        foreach ($statePath in $preservedState.Keys) {
            if ((Get-IsolatedSHA256 $statePath) -ne $preservedState[$statePath]) { throw 'Existing isolated authentication/settings state changed' }
        }
        $checkLog = Join-Path $evidence ($step.name + '-runtime.log')
        & (Join-Path $target 'AIRWorker.exe') --motion-runtime-check *> $checkLog
        if ($LASTEXITCODE -ne 0) { throw "Restored runtime check failed: $($step.name)" }
        $runtime=Get-Content -LiteralPath $checkLog -Raw | ConvertFrom-Json
        $scoped=@($runtime.capabilities.air_motion.transports) -contains 'supabase-scoped/v1'
        if ($actual -eq $NewVersion -and -not $scoped) { throw 'Updated package lacks the central Native transport capability' }
        if ($actual -eq $PreviousVersion -and $scoped) { throw 'Rollback did not restore the previous transport contract' }
        $results += @{step=$step.name;version=$actual;installer_exit=$setup.ExitCode;settings_sha256=$after;runtime_check='PASS'}
    }
    @{passed=$true;steps=$results;distribution_allowed=$false;scope='Private installation upgrade/downgrade; no operational install or queue'} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $evidence 'qa-result.json') -Encoding utf8
} catch {
    @{passed=$false;steps=$results;error=$_.Exception.Message;distribution_allowed=$false} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $evidence 'qa-result.json') -Encoding utf8
    throw
}
