; MOTION-008A: same existing AIRWorker onedir payload, private test channel only.
; No production AppId, startup entry, update registration, or application closing.
#ifndef PackageDir
  #error PackageDir is required
#endif
#ifndef OutputPath
  #error OutputPath is required
#endif
#ifndef TestVersion
  #define TestVersion "0.0.8.8"
#endif
[Setup]
AppId={{8318191C-7DA1-4AA9-89F0-8BFBBE9D008A}
AppName=AIR Worker Isolated 008A TEST-ONLY NOT-FOR-PRODUCTION
AppVersion={#TestVersion}
AppPublisher=AIR Studio
DefaultDirName={localappdata}\AIRStudio\AIRWorker-Isolated-008A-Test
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
CreateUninstallRegKey=no
CloseApplications=no
RestartApplications=no
OutputDir={#OutputPath}
OutputBaseFilename=AIRWorker-Isolated-008A-TEST-ONLY-{#TestVersion}
Compression=lzma2/fast
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
[Files]
Source: "{#PackageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if DirExists(ExpandConstant('{app}')) and
     not FileExists(ExpandConstant('{app}\isolated-package.json')) then
    Result := 'Use a NEW dedicated test directory. Existing unmarked directories and operational Worker installations cannot be replaced.';
end;
