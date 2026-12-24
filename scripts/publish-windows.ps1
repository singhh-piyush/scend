# Publishes the Windows downloads of the version in package.json on GitHub.
# Run "Build desktop downloads" on main first, for win-x64 and win-arm64.
#   powershell -ExecutionPolicy Bypass -File scripts\publish-windows.ps1
# Add -Check to download and verify everything without publishing.
# Add -Thumbprint <certificate thumbprint> to sign the downloads first. This
# needs npm ci, and the certificate has to be available in this Windows account.
param([switch]$Check, [string]$Thumbprint)
$ErrorActionPreference = 'Stop'
$repo = 'singhh-piyush/scend'
$root = Split-Path $PSScriptRoot
$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$notes = Join-Path $root "docs/releases/$version.md"
if (!(Test-Path $notes)) { throw "Missing $notes" }
if ($Thumbprint -and (Get-Content $notes -Raw) -match 'installer is (\*\*)?(not signed|unsigned)') { throw "$notes still says that the installer is unsigned" }

$commit = gh api "repos/$repo/commits/main" --jq .sha
if ($LASTEXITCODE) { throw 'Could not reach GitHub. Is gh signed in?' }
if ((git -C $root rev-parse HEAD) -ne $commit) { throw 'This folder is not on the latest main. Fetch and switch to origin/main first.' }
if (git -C $root status --porcelain -- package.json docs/releases) { throw 'package.json or the release notes have local changes' }
$tags = @(gh api "repos/$repo/releases?per_page=100" --jq '.[].tag_name')
if ($LASTEXITCODE) { throw 'Could not list the releases' }
if ($tags -contains "v$version") { throw "v$version is already published" }

$dir = Join-Path ([IO.Path]::GetTempPath()) "scend-v$version"
if (Test-Path $dir) { Remove-Item $dir -Recurse -Force }
$files = foreach ($arch in 'x64', 'arm64') {
  # Only a build that passed on exactly this commit counts.
  $run = $null
  $ids = @(gh api "repos/$repo/actions/workflows/desktop-downloads.yml/runs?branch=main&status=success&head_sha=$commit" --jq '.workflow_runs[].id')
  if ($LASTEXITCODE) { throw 'Could not list the builds' }
  foreach ($id in $ids) {
    $names = @(gh api "repos/$repo/actions/runs/$id/artifacts" --jq '.artifacts[] | select(.expired | not) | .name')
    if ($names -contains "win-$arch") { $run = $id; break }
  }
  if (!$run) { throw "No finished win-$arch build of the latest main" }
  gh run download $run --repo $repo --dir (Join-Path $dir $arch) --name "win-$arch" | Out-Host
  if ($LASTEXITCODE) { throw "Could not download win-$arch" }
  if ($Thumbprint) {
    $built = Join-Path $dir $arch
    $signed = Join-Path $dir "signed-$arch"
    & (Join-Path $PSScriptRoot 'sign-windows.ps1') -Zip (Join-Path $built "Scend-$version-win-$arch.zip") -Arch $arch -Thumbprint $Thumbprint -Output $signed | Out-Host
    Remove-Item -LiteralPath $built -Recurse -Force
  }
  foreach ($name in "Scend-$version-win-$arch-Setup.exe", "Scend-$version-win-$arch.zip") {
    $file = @(Get-ChildItem $dir -Recurse -File -Filter $name)
    if ($file.Count -ne 1) { throw "Missing $name" }
    $file[0]
  }
}
$sums = $files | Sort-Object Name | ForEach-Object {
  (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + $_.Name
}
$sumsPath = Join-Path $dir 'SHA256SUMS'
[IO.File]::WriteAllText($sumsPath, ($sums -join "`n") + "`n")
$sums
if ($Check) { "Everything is ready in $dir. Nothing was published."; exit 0 }

gh release create "v$version" --repo $repo --target $commit --title "Scend $version" --notes-file $notes --latest @($files.FullName) $sumsPath
if ($LASTEXITCODE) { throw 'Could not publish the release' }
"Published: https://github.com/$repo/releases/tag/v$version"
