#define MyAppName "VoiceTyperPC"
#define MyAppVersion "1.2.0"
#define MyAppPublisher "VoiceTyperPC"
#define MyAppExeName "VoiceTyperPCBridge.exe"

[Setup]
AppId={{7A6231E2-5860-458B-B82A-E1A3342D9EFA}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\VoiceTyperPC
DefaultGroupName={#MyAppName}
UninstallDisplayName={#MyAppName} PC Bridge
UninstallDisplayIcon={app}\{#MyAppExeName}
OutputDir=..\dist\installer
OutputBaseFilename=VoiceTyperPC-Setup-{#MyAppVersion}
SetupIconFile=..\app_icon.ico
Compression=lzma2/max
SolidCompression=yes
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
RestartIfNeededByRun=no
CloseApplications=no
WizardStyle=modern
MinVersion=10.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription={#MyAppName} PC Bridge Installer
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}

[Tasks]
Name: "autostart"; Description: "Start the bridge silently with Windows (recommended)"; GroupDescription: "Startup:"

[Files]
Source: "stop-existing-bridge.ps1"; DestDir: "{app}"; Flags: ignoreversion; BeforeInstall: StopBridgeProcesses
Source: "..\dist\pyinstaller\VoiceTyperPCBridge\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\platform-tools\adb.exe"; DestDir: "{app}\platform-tools"; Flags: ignoreversion
Source: "..\platform-tools\AdbWinApi.dll"; DestDir: "{app}\platform-tools"; Flags: ignoreversion
Source: "..\platform-tools\AdbWinUsbApi.dll"; DestDir: "{app}\platform-tools"; Flags: ignoreversion
Source: "..\platform-tools\NOTICE.txt"; DestDir: "{app}\platform-tools"; Flags: ignoreversion skipifsourcedoesntexist
Source: "..\app_icon.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\VOICE_COMMANDS.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\QUICKSTART.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\pair_phone.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\pair_phone.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\diagnose.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\diagnose.bat"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\VoiceTyperPC Bridge"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\Pair phone (first time)"; Filename: "{app}\pair_phone.bat"; WorkingDir: "{app}"
Name: "{group}\Set up wireless (USB)"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--setup-wireless"; WorkingDir: "{app}"
Name: "{group}\Diagnostics"; Filename: "{app}\diagnose.bat"; WorkingDir: "{app}"
Name: "{group}\Quick start guide"; Filename: "{app}\QUICKSTART.txt"
Name: "{group}\Voice commands (help)"; Filename: "{app}\VOICE_COMMANDS.md"
Name: "{group}\Uninstall VoiceTyperPC"; Filename: "{uninstallexe}"
Name: "{userstartup}\VoiceTyperPC Bridge"; Filename: "{app}\{#MyAppExeName}"; Tasks: autostart; Flags: createonlyiffileexists

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Start the bridge now"; Flags: nowait
Filename: "{app}\{#MyAppExeName}"; Parameters: "--setup-wireless"; Description: "Set up wireless now (connect the phone by USB first)"; Flags: postinstall nowait skipifsilent

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\stop-existing-bridge.ps1"""; Flags: runhidden; RunOnceId: "StopVoiceTyperBridge"

[UninstallDelete]
Type: files; Name: "{app}\bridge.log"
Type: files; Name: "{app}\wireless.json"
Type: dirifempty; Name: "{app}\platform-tools"
Type: dirifempty; Name: "{app}"

[Code]
var
  ResultCode: Integer;

procedure StopBridgeProcesses;
var
  Ps: String;
begin
  { Installed standalone bridge may be holding the app files. }
  Exec('taskkill.exe', '/F /IM VoiceTyperPCBridge.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  { Dev bridge started by setup_pc_bridge.bat may be holding port 8765. }
  Ps := '-NoProfile -ExecutionPolicy Bypass -Command "' +
        'Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like ''*pc_bridge.py*'' -and $_.Name -match ''^pythonw?\.exe$'' } | ' +
        'ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"';
  Exec('powershell.exe', Ps, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

