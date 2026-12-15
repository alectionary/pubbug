[Setup]
AppId=org.pubbug.companion
AppName=PubBug Companion
AppVersion=1.0.0
AppPublisher=PubBug
AppPublisherURL=https://pubbug.org
AppSupportURL=https://github.com/dnncha/pubbug/issues
DefaultDirName={localappdata}\Programs\PubBug Companion
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableWelcomePage=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
MinVersion=10.0.17763
AppMutex=Local\PubBugCompanionWindow
SetupIconFile=PubBug.ico
UninstallDisplayIcon={app}\PubBug.exe
OutputBaseFilename=PubBug-Setup
OutputDir=out
Compression=zip
SolidCompression=no
WizardStyle=modern
[Files]
Source: "payload\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
[Icons]
Name: "{userprograms}\PubBug Companion"; Filename: "{app}\PubBug.exe"
[Run]
Filename: "{app}\PubBug.exe"; Description: "Open PubBug Companion"; Flags: nowait postinstall skipifsilent
