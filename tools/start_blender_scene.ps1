$ErrorActionPreference='Stop'
$taskRoot=[System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$taskPython=(Get-Command python -ErrorAction Stop).Source
if (!$env:AIR_BLENDER_CODEX_PATH -and (Get-Command Get-AppxPackage -ErrorAction SilentlyContinue)) {
    $package = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($package) {
        $runtime = Join-Path $package.InstallLocation 'app\resources\codex.exe'
        if (Test-Path -LiteralPath $runtime -PathType Leaf) { $env:CODEX_APP_RUNTIME_CLI_PATH = $runtime }
    }
}
$taskHome=if($env:AIR_BLENDER_WORK_DIR){$env:AIR_BLENDER_WORK_DIR}else{'D:\AIRTools\blender-jobs'}
if (Test-Path -LiteralPath 'G:\WorkData\Caches') {
    if (!$env:OPTIX_CACHE_PATH) { $env:OPTIX_CACHE_PATH='G:\WorkData\Caches\Optix' }
    if (!$env:CUDA_CACHE_PATH) { $env:CUDA_CACHE_PATH='G:\WorkData\Caches\CUDA' }
    [System.IO.Directory]::CreateDirectory($env:OPTIX_CACHE_PATH) | Out-Null
    [System.IO.Directory]::CreateDirectory($env:CUDA_CACHE_PATH) | Out-Null
}
if (!$env:AIR_BLENDER_CHECK_DIR -and (Test-Path -LiteralPath 'G:\WorkData\TestOutputs')) {
    $env:AIR_BLENDER_CHECK_DIR='G:\WorkData\TestOutputs\BlenderDirector'
}
[System.IO.Directory]::CreateDirectory($taskHome) | Out-Null
$taskWorker=Join-Path $taskRoot 'worker\blender_scene_worker.py'
Start-Process -FilePath $taskPython -ArgumentList @('-X','utf8','-u',('"'+$taskWorker+'"')) -WorkingDirectory $taskRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskHome 'worker.stdout.log') -RedirectStandardError (Join-Path $taskHome 'worker.stderr.log') | Out-Null
Write-Output 'Blender worker started. Existing workers were preserved.'
