# Run in a Windows x64 PowerShell 7 shell after npm ci.
[CmdletBinding()]
param(
    [string]$Identity = 'app.scend.desktop',
    [string]$AppName = 'Scend',
    [Parameter(Mandatory)][string]$Publisher,
    [Parameter(Mandatory)][string]$DisplayName,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [string]$KitVersion = '10.0.26100.0'
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$dest = [IO.Path]::GetFullPath($OutputDirectory)
if (Test-Path -LiteralPath $dest) { throw 'Choose a new output directory' }
$s = (New-Item -ItemType Directory -Path $dest).FullName
$sdk = "${env:ProgramFiles(x86)}\Windows Kits\10\bin\$KitVersion\x64"
$finder = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vs = & $finder -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { throw 'Visual Studio C++ x64 tools not found' }
$vc = (Get-ChildItem "$vs\VC\Tools\MSVC" -Directory | Sort-Object Name -Descending | Select-Object -First 1).FullName
$version = (Get-Content -Raw "$root\package.json" | ConvertFrom-Json).version + '.0'
if ($version -notmatch '^\d+\.\d+\.\d+\.0$') { throw 'Expected a stable version' }
$oldInclude=$env:INCLUDE
$oldLib=$env:LIB
Push-Location $root
try {
    $id='microsoft.gaming.xboxgamebar'
    $release='7.3.2607010'
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/$id/$release/$id.$release.nupkg" -OutFile "$s\sdk.zip"
    if ((Get-FileHash "$s\sdk.zip").Hash -ne '20230E0A1544EBB391764E13CDBAA1EDA86239968444B599FCC9FA1E3D748FF1') { throw 'SDK checksum mismatch' }
    Expand-Archive "$s\sdk.zip" $s
    & "$sdk\cppwinrt.exe" -in "$s\lib\uap10.0" -ref sdk -out "$s\gen"
    if ($LASTEXITCODE) { throw 'C++/WinRT projection failed' }
    # Electron resolves its binary lazily on a clean npm installation.
    & node -e "require('node:fs').accessSync(require('electron'))"
    if ($LASTEXITCODE) { throw 'Electron runtime missing' }
    & node_modules\.bin\electron-builder.cmd --dir --win --x64 --publish never "--config.directories.output=$s/eb" "--config.electronDist=node_modules/electron/dist"
    if ($LASTEXITCODE) { throw 'Electron packaging failed' }
    $kit=Split-Path (Split-Path (Split-Path $sdk))
    $inc="$kit\Include\$KitVersion"
    $lib="$kit\Lib\$KitVersion"
    $env:INCLUDE="$s\gen;$vc\include;$inc\cppwinrt;$inc\ucrt;$inc\um;$inc\shared;$inc\winrt"
    $env:LIB="$vc\lib\x64\store;$vc\lib\x64;$lib\ucrt\x64;$lib\um\x64"
    Set-Location $s
    & "$vc\bin\Hostx64\x64\cl.exe" /nologo /std:c++20 /utf-8 /permissive- /bigobj /O1 /MD /EHsc /guard:cf /DUNICODE /D_UNICODE /DWINAPI_FAMILY=WINAPI_FAMILY_APP "$root\packaging\store\Widget.cpp" /link /APPCONTAINER /SUBSYSTEM:WINDOWS /DYNAMICBASE /NXCOMPAT /guard:cf windowsapp.lib vcruntime.lib /out:Widget.exe
    if ($LASTEXITCODE) { throw 'Widget build failed' }
    Set-Location $root
    $stage="$s\msix"
    New-Item -ItemType Directory -Force "$stage\Assets","$stage\GameBar","$stage\Desktop"|Out-Null
    robocopy "$s\eb\win-unpacked" "$stage\Desktop" /E /XF default_app.asar version /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) {throw 'Failed staging'}
    foreach($a in 'Store','Tile','Small','Splash'){Copy-Item -LiteralPath "$PSScriptRoot\Assets\$a.png" -Destination "$stage\Assets"}
    Copy-Item "$PSScriptRoot\Assets\Small.png" "$stage\GameBar\Icon.png"
    Copy-Item "$s\Widget.exe","$s\lib\uap10.0\*.winmd","$s\private\*.winmd","$s\runtimes\win10-x64\native\*" -Destination $stage
    Copy-Item "$s\license.txt" "$stage\GameBarSDK-LICENSE.txt"
    $proxy=[regex]::Match((Get-Content -Raw "$s\readme.txt"),'(?s)<Extension Category="windows.activatableClass.proxyStub">.*?</Extension>').Value
    if(!$proxy){throw 'no proxy'}
    $xml=(Get-Content -Raw packaging/store/Manifest.xml).Replace('@PROXY@',$proxy).Replace('@NAME@',[Security.SecurityElement]::Escape($Identity)).Replace('@PUBLISHER@',[Security.SecurityElement]::Escape($Publisher)).Replace('@APPNAME@',[Security.SecurityElement]::Escape($AppName)).Replace('@DISPLAY@',[Security.SecurityElement]::Escape($DisplayName)).Replace('@VERSION@',$version)
    [IO.File]::WriteAllText("$stage\AppxManifest.xml",$xml)
    & "$sdk\makeappx.exe" pack /o /d $stage /p "$s\Scend_$($version)_x64.msix" *> "$s\pack.log"
    Get-Content "$s\pack.log" -Tail 6
    if ($LASTEXITCODE) { throw 'MSIX creation failed' }
    & "$sdk\makeappx.exe" unpack /p "$s\Scend_$($version)_x64.msix" /d "$s\verified" /o
    if ($LASTEXITCODE) { throw 'MSIX verification failed' }
    Get-FileHash "$s\Scend_$($version)_x64.msix"
} finally {
    $env:INCLUDE=$oldInclude
    $env:LIB=$oldLib
    Pop-Location
}
