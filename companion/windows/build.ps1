$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$payload = Join-Path $PWD 'payload'
New-Item $payload -ItemType Directory -Force | Out-Null
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $compiler /nologo /target:winexe /platform:anycpu /win32icon:PubBug.ico /out:payload\PubBug.exe /reference:System.Windows.Forms.dll /reference:System.Drawing.dll Companion.cs
if ($LASTEXITCODE) { throw 'Launcher compilation failed' }
$inno = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
if (!(Test-Path $inno)) {
    choco install innosetup -y --no-progress
    if ($LASTEXITCODE) { throw 'Inno Setup unavailable' }
}
$node = 'node-v24.24.0-win-x64'
Invoke-WebRequest "https://nodejs.org/dist/v24.24.0/$node.zip" -OutFile node.zip
if ((Get-FileHash node.zip).Hash -ne '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc') { throw 'Node checksum mismatch' }
tar -xf node.zip "$node/node.exe" "$node/LICENSE"
if ($LASTEXITCODE) { throw 'Node extraction failed' }
Copy-Item "$node/node.exe" $payload
Copy-Item "$node/LICENSE" "$payload/Node-LICENSE"
Invoke-WebRequest 'https://registry.npmjs.org/@openai/codex/-/codex-0.177.4-win32-x64.tgz' -OutFile codex.tgz
$expected = [Convert]::ToHexString([Convert]::FromBase64String('DYswDG//5F6E1/a5g16ymZV5lx5/zdhiY0tIMGqj2mYOD2/LO3/ymubqjP/HFdMfYv3Lx30mYrz8Fx/YscL+dg=='))
if ((Get-FileHash codex.tgz -Algorithm SHA512).Hash -ne $expected) { throw 'Codex checksum mismatch' }
tar -xf codex.tgz
if ($LASTEXITCODE) { throw 'Codex extraction failed' }
$vendor = 'package/vendor/x86_64-pc-windows-msvc'
Copy-Item "$vendor/bin/codex.exe" $payload
Copy-Item "$vendor/codex-resources/*.exe" $payload
foreach ($file in 'LICENSE','NOTICE') {
    Invoke-WebRequest "https://raw.githubusercontent.com/openai/codex/rust-v0.177.4/$file" -OutFile "$payload/Codex-$file"
}
Copy-Item ../../LICENSE "$payload/PubBug-LICENSE"
Copy-Item ../../bin/pubbug-studio.mjs "$payload/studio.mjs"
& $inno /Qp setup.iss
if ($LASTEXITCODE) { throw 'Packaging failed' }
