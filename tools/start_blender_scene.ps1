$ErrorActionPreference='Stop'
$taskRoot=[System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$taskPython=(Get-Command python -ErrorAction Stop).Source
$taskHome=if($env:AIR_BLENDER_WORK_DIR){$env:AIR_BLENDER_WORK_DIR}else{'D:\AIRTools\blender-jobs'}
[System.IO.Directory]::CreateDirectory($taskHome) | Out-Null
$taskWorker=Join-Path $taskRoot 'worker\blender_scene_worker.py'
Start-Process -FilePath $taskPython -ArgumentList @('-X','utf8','-u',('"'+$taskWorker+'"')) -WorkingDirectory $taskRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskHome 'worker.stdout.log') -RedirectStandardError (Join-Path $taskHome 'worker.stderr.log') | Out-Null
Write-Output 'Blender worker started. Existing workers were preserved.'
