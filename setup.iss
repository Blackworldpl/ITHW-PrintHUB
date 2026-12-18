#ifndef AppVer
  #define AppVer "0.0.0"
#endif
[Setup]
AppId=ITHW.PrintHUB
AppName=PrintHUB
AppVersion={#AppVer}
AppPublisher=IT HARDWARE
DefaultDirName={localappdata}\Programs\ITHW\PrintHUB
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
WizardStyle=modern
SetupIconFile=icons\icon.ico
UninstallDisplayIcon={app}\PrintHUB.exe
OutputDir=dist
OutputBaseFilename=PrintHUB-Setup-x64
Compression=lzma2
CloseApplications=yes
[Languages]
Name: "pl"; MessagesFile: "compiler:Languages\Polish.isl"
[Tasks]
Name: desktopicon; Description: "Utwórz skrót na pulpicie"
[Files]
Source: "dist\PrintHUB.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist\PrintHUB-CLI.exe"; DestDir: "{app}"; Flags: ignoreversion
[InstallDelete]
; Shortcuts left by earlier builds of this program under other names.
Type: files; Name: "{autoprograms}\Zebra Studio.lnk"
Type: files; Name: "{autodesktop}\Zebra Studio.lnk"
Type: files; Name: "{autoprograms}\STRIPY.lnk"
Type: files; Name: "{autodesktop}\STRIPY.lnk"
[Icons]
Name: "{autoprograms}\PrintHUB"; Filename: "{app}\PrintHUB.exe"; AppUserModelID: "pl.ithw.printhub"
Name: "{autodesktop}\PrintHUB"; Filename: "{app}\PrintHUB.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\PrintHUB.exe"; Description: "Uruchom PrintHUB"; Flags: postinstall nowait skipifsilent
; Update from inside the app (/SILENT /RELAUNCH=1): start the new version straight away.
; Only then: other silent installs (CI, deployment tools) must not leave the app running.
Filename: "{app}\PrintHUB.exe"; Flags: nowait; Check: Relaunch
[Code]
function Relaunch(): Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:RELAUNCH|0}') = '1');
end;

function InitializeSetup(): Boolean;
begin
  Result := DirExists(ExpandConstant('{pf32}\Microsoft\EdgeWebView\Application')) or DirExists(ExpandConstant('{localappdata}\Microsoft\EdgeWebView\Application')) or DirExists(ExpandConstant('{pf64}\Microsoft\EdgeWebView\Application'));
  if not Result then MsgBox('Brak Microsoft Edge WebView2 Runtime. Zainstaluj składnik WebView2 i uruchom instalator ponownie.', mbError, MB_OK);
end;

// An install made by an earlier build of this program under its former name is removed first.
// Its data folder is not touched: PrintHUB copies it on first start.
procedure CurStepChanged(CurStep: TSetupStep);
var
  Uninstaller: String;
  Code: Integer;
begin
  if CurStep = ssInstall then
    if RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\ITHW.ZebraStudio_is1', 'UninstallString', Uninstaller) then
    begin
      Uninstaller := RemoveQuotes(Uninstaller);
      if FileExists(Uninstaller) then
        Exec(Uninstaller, '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART', '', SW_HIDE, ewWaitUntilTerminated, Code);
    end;
end;
