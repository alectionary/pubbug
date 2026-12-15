$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$makeappx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\makeappx.exe" | Sort-Object FullName -Descending | Select-Object -First 1
if (!$makeappx) { throw 'Windows SDK required' }
$identity = @($env:STORE_IDENTITY, $env:STORE_PUBLISHER, $env:STORE_PUBLISHER_NAME, $env:STORE_PRODUCT_NAME)
$configured = @($identity | Where-Object { ![string]::IsNullOrWhiteSpace($_) }).Count
if ($configured -eq 0) {
    $identity = 'PubBug.Validation', 'CN=PubBugValidation', 'PubBug Validation', 'PubBug Companion (Validation)'
    $name = 'PubBug-validation-only'
} elseif ($configured -eq 4) {
    $name = 'PubBug-Store'
} else { throw 'Supply all four Partner Center identity fields together' }
$stage = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
$unpacked = "$stage-unpacked"
$output = "$PWD\out\$name.msix"
try {
    Copy-Item payload $stage -Recurse
    Copy-Item Assets $stage -Recurse
    [xml]$manifest = @'
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities" IgnorableNamespaces="uap rescap">
  <Identity Name="" Publisher="" Version="1.1.0.0" ProcessorArchitecture="x64"/>
  <Properties>
    <DisplayName/>
    <PublisherDisplayName/>
    <Logo>Assets\Logo50.png</Logo>
  </Properties>
  <Resources><Resource Language="en-us"/></Resources>
  <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0"/></Dependencies>
  <Applications>
    <Application Id="PubBug" Executable="PubBug.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="" Description="Connect your local AI tools to PubBug Agent Studio" BackgroundColor="transparent" Square44x44Logo="Assets\Logo44.png" Square150x150Logo="Assets\Logo150.png"/>
    </Application>
  </Applications>
  <Capabilities><rescap:Capability Name="runFullTrust"/></Capabilities>
</Package>
'@
    $manifest.Package.Identity.SetAttribute('Name', $identity[0])
    $manifest.Package.Identity.SetAttribute('Publisher', $identity[1])
    $manifest.Package.Properties.PublisherDisplayName = $identity[2]
    $manifest.Package.Properties.DisplayName = $identity[3]
    $manifest.Package.Applications.Application.VisualElements.SetAttribute('DisplayName', $identity[3])
    $manifest.Save("$stage\AppxManifest.xml")
    & $makeappx.FullName pack /o /d $stage /p $output
    if ($LASTEXITCODE) { throw 'MSIX packaging failed' }
    & $makeappx.FullName unpack /o /p $output /d $unpacked
    if ($LASTEXITCODE) { throw 'MSIX extraction failed' }
    foreach ($file in Get-ChildItem $stage -Recurse -File) {
        $relative = [IO.Path]::GetRelativePath($stage, $file.FullName)
        if ((Get-FileHash $file.FullName).Hash -ne (Get-FileHash "$unpacked\$relative").Hash) { throw "Mismatch in $relative" }
    }
    & ./test.ps1 -Extracted $unpacked
    Get-FileHash $output | Format-List
} finally {
    Remove-Item $stage,$unpacked -Recurse -Force -ErrorAction SilentlyContinue
}
