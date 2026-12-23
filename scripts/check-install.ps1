# Installs Scend on a clean Windows machine and starts it, then installs the
# last published release and updates it. Used by desktop-downloads.yml.
# It removes Scend's settings, so never run it on your own computer.
param(
  [Parameter(Mandatory)] [string]$Setup,
  [Parameter(Mandatory)] [string]$Arch
)
$ErrorActionPreference = 'Stop'
if (!$env:GITHUB_ACTIONS) { throw 'Run this on a hosted runner only.' }
$settings = Join-Path $env:APPDATA 'Scend'
$preferences = Join-Path $settings 'preferences.json'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version

function Install([string]$path) {
  $process = Start-Process -FilePath $path -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
  if ($process.ExitCode) { throw "$path exited with $($process.ExitCode)" }
  $exe = @(Get-ChildItem "$env:LOCALAPPDATA/Programs" -Recurse -Filter Scend.exe -File)
  if ($exe.Count -ne 1) { throw "Expected one installation, found $($exe.Count)" }
  $exe[0]
}

function Assert-Version($exe, [string]$expected) {
  $actual = $exe.VersionInfo.ProductVersion
  if ($actual -notlike "$expected*") { throw "Expected version $expected, found $actual" }
}

# The window has to open and stay open.
function Assert-Start($exe, [string]$name) {
  Start-Process -FilePath $exe.FullName
  $window = $null
  foreach ($second in 1..60) {
    Start-Sleep 1
    $window = Get-Process Scend -ErrorAction SilentlyContinue |
      Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if ($window) { break }
  }
  if (!$window) { throw "${name}: no window after 60 seconds" }
  Start-Sleep 10
  $window.Refresh()
  if ($window.HasExited -or !$window.Responding) { throw "${name}: Scend closed or stopped responding" }
  Write-Output "${name}: '$($window.MainWindowTitle)' opened after about $second s and stayed open"
  Get-Process Scend | Stop-Process -Force
  Start-Sleep 3
}

if (Test-Path $settings) { Remove-Item $settings -Recurse -Force }
$exe = Install $Setup
Assert-Version $exe $version
Assert-Start $exe 'Fresh installation'
$process = Start-Process (Join-Path $exe.DirectoryName 'Uninstall Scend.exe') -ArgumentList '/S' -Wait -PassThru
if ($process.ExitCode) { throw 'Uninstall failed' }

$last = gh api "repos/$env:GITHUB_REPOSITORY/releases/latest" --jq .tag_name
if ($LASTEXITCODE) { throw 'Could not find the last release' }
if ($last -eq "v$version") {
  Write-Output "$last is this version, so there is no update to test"
  exit 0
}
$old = Join-Path $env:RUNNER_TEMP 'last-release'
gh release download $last --repo $env:GITHUB_REPOSITORY --dir $old --pattern "*-win-$Arch-Setup.exe"
if ($LASTEXITCODE) { throw "Could not download $last" }
if (Test-Path $settings) { Remove-Item $settings -Recurse -Force }
$exe = Install (Get-Item "$old/*-Setup.exe").FullName
Assert-Version $exe $last.Substring(1)
New-Item -ItemType Directory -Force $settings | Out-Null
[IO.File]::WriteAllText($preferences, '{"theme":"dark","reviewMode":"auto"}')
Assert-Start $exe "$last"

$exe = Install $Setup
Assert-Version $exe $version
Assert-Start $exe "Update from $last"
$kept = Get-Content $preferences -Raw | ConvertFrom-Json
if ($kept.theme -ne 'dark') { throw 'The update lost a setting' }
if ($kept.reviewMode -eq 'auto') { throw 'The hidden Auto level survived the update' }
Write-Output "Settings kept, approval level is now '$($kept.reviewMode)'"
