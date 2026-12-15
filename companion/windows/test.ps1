param([string]$Extracted)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$dir = "$env:LOCALAPPDATA\Programs\PubBug Companion"
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'PubBug Companion.lnk'
function Invoke-Installer($file) {
    $result = Start-Process -FilePath $file -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART' -PassThru -Wait
    if ($result.ExitCode -ne 0) { throw "Installer exit $($result.ExitCode)" }
}
if ($Extracted) { $dir = $Extracted } else {
    Invoke-Installer "$PWD\out\PubBug-Setup.exe"
    if (!(Test-Path $shortcut)) { throw 'Missing Start menu shortcut' }
}
if ((Get-FileHash "$dir\studio.mjs").Hash -ne (Get-FileHash ../../bin/pubbug-studio.mjs).Hash) { throw 'Installed Companion differs from source' }
& "$dir\codex.exe" --version
if ($LASTEXITCODE) { throw 'Bundled Codex failed' }
$proc = Start-Process "$dir\PubBug.exe" -PassThru
try {
    $ready = $false
    for ($i=0; $i -lt 50; $i++) {
        if ($proc.HasExited) { throw "Unexpected exit $($proc.ExitCode)" }
        try {
            $page = Invoke-WebRequest 'http://127.0.0.1:3976/' -TimeoutSec 2
            if ($page.Content.Contains("Connect this tab")) { $ready=$true; break }
        } catch { Start-Sleep -Milliseconds 300 }
    }
    if (!$ready) { throw 'Companion did not start' }
    & "$dir\node.exe" ../../scripts/studio-smoke.mjs
    if ($LASTEXITCODE) { throw 'Pairing checks failed' }
    $second = Start-Process "$dir\PubBug.exe" -PassThru
    if (!$second.WaitForExit(8000)) { throw 'Duplicate app did not return' }
    if (!$proc.MainWindowHandle) { throw 'Sign-in window missing' }
    if ($Extracted -and $env:GITHUB_ACTIONS) { & ./listing.ps1 -Window $proc.MainWindowHandle }
    Write-Host "Sign-in window and loopback pairing verified"
} finally {
    Start-Process "$dir\PubBug.exe" -ArgumentList '--quit' -Wait
    if (!$proc.WaitForExit(10000)) { throw 'Quit failed' }
}
if (Get-NetTCPConnection -LocalPort 3976 -State Listen -ErrorAction SilentlyContinue) { throw 'Orphan server' }
if ($Extracted) { return }
Invoke-Installer "$dir\unins000.exe"
if ((Test-Path "$dir\PubBug.exe") -or (Test-Path $shortcut)) { throw 'Removal failed' }
Write-Host 'Quit and uninstall passed'
Get-FileHash out/PubBug-Setup.exe | Format-List
