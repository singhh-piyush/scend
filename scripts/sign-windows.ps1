# Signs a finished Windows build with a code signing certificate that is
# available in this Windows account, for example through SimplySign Desktop.
# Takes the portable ZIP of a build, signs every program file in it that has no
# valid signature, and makes a new ZIP and a signed installer from those files.
# The certificate is named by its thumbprint, which is public. The key stays
# with the certificate provider: never add a key, PFX or password to this repo.
# Used by publish-windows.ps1 and tested by desktop-downloads.yml.
param(
  [Parameter(Mandatory)] [string]$Zip,
  [Parameter(Mandatory)] [ValidateSet('x64', 'arm64')] [string]$Arch,
  [Parameter(Mandatory)] [string]$Thumbprint,
  [Parameter(Mandatory)] [string]$Output
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$Zip = (Resolve-Path -LiteralPath $Zip).Path
$Output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
$Thumbprint = ($Thumbprint -replace '\s', '').ToUpperInvariant()
if ($Thumbprint -notmatch '^[0-9A-F]{40}$') { throw 'The thumbprint must have 40 hexadecimal characters' }
if (Test-Path -LiteralPath $Output) { throw "$Output already exists" }
$builder = Join-Path $root 'node_modules/electron-builder/cli.js'
if (!(Test-Path -LiteralPath $builder)) { throw 'Run npm ci first' }

$certificate = Get-ChildItem Cert:\CurrentUser\My, Cert:\LocalMachine\My |
  Where-Object { $_.Thumbprint -eq $Thumbprint } | Select-Object -First 1
if (!$certificate) { throw 'Windows does not list this certificate. Sign in to the certificate app first.' }
if ($certificate.NotAfter -lt (Get-Date)) { throw 'This certificate has expired' }
$subject = $certificate.Subject

function Assert-Signed([string]$path) {
  $signature = Get-AuthenticodeSignature -LiteralPath $path
  if ($signature.Status -ne 'Valid') { throw "$path is not validly signed: $($signature.StatusMessage)" }
  if ($signature.SignerCertificate.Thumbprint -ne $Thumbprint) { throw "$path is signed by someone else" }
  # Without a timestamp the signature ends with the certificate.
  if (!$signature.TimeStamperCertificate) { throw "$path has no timestamp" }
}

$name = (Get-Item -LiteralPath $Zip).BaseName
if ($name -notlike "*-win-$Arch") { throw "$Zip is not a $Arch build" }
$work = Join-Path ([IO.Path]::GetTempPath()) ('scend-sign-' + [Guid]::NewGuid().ToString('N'))
$app = Join-Path $work 'app'
$nsis = $env:ELECTRON_BUILDER_NSIS_DIR
Push-Location $root
try {
  Expand-Archive -LiteralPath $Zip -DestinationPath $app
  # winCodeSign 1.1.0 is a ZIP with Microsoft's own signtool. The older default
  # needs administrator rights to unpack.
  $signtool = node -e "require('app-builder-lib/out/toolsets/windows').getSignToolPath('1.1.0', true).then(p => console.log(p.path))" | Select-Object -Last 1
  if ($LASTEXITCODE -or !(Test-Path -LiteralPath $signtool)) { throw 'Could not get signtool' }
  # As in desktop-downloads.yml: the bundled .cmd wrapper loses quotes.
  $bundle = node -e "require('app-builder-lib/out/toolsets/windows').getMakeNsisPath(require('./package.json').build.toolsets.nsis).then(p => console.log(require('node:path').dirname(p.path)))" | Select-Object -Last 1
  if ($LASTEXITCODE) { throw 'NSIS download failed' }
  if (!$nsis) { $env:ELECTRON_BUILDER_NSIS_DIR = Join-Path $bundle 'windows' }

  # Files that their own publisher signed keep that signature.
  $programs = @(Get-ChildItem -LiteralPath $app -Recurse -File |
    Where-Object { $_.Extension -in '.exe', '.dll', '.node' })
  $unsigned = @($programs | Where-Object { (Get-AuthenticodeSignature -LiteralPath $_.FullName).Status -ne 'Valid' })
  if ('Scend.exe' -notin $unsigned.Name) { throw 'Scend.exe is missing or already signed' }
  for ($i = 0; $i -lt $unsigned.Count; $i += 20) {
    $batch = @($unsigned[$i..([Math]::Min($i + 19, $unsigned.Count - 1))].FullName)
    & $signtool sign /sha1 $Thumbprint /fd sha256 /tr http://timestamp.digicert.com /td sha256 /d Scend $batch | Out-Host
    if ($LASTEXITCODE) { throw 'Signing failed' }
  }
  foreach ($file in $unsigned) { Assert-Signed $file.FullName }

  # Packs the signed files again. Also signs the uninstaller and the installer.
  node $builder --win zip nsis "--$Arch" --prepackaged $app --publish never `
    "--config.directories.output=$work/dist" `
    '--config.toolsets.winCodeSign=1.1.0' `
    '--config.forceCodeSigning=true' `
    "--config.win.signtoolOptions.certificateSha1=$Thumbprint" `
    '--config.win.signtoolOptions.signingHashAlgorithms=sha256' | Out-Host
  if ($LASTEXITCODE) { throw 'Packaging failed' }
  $setup = Join-Path $work "dist/$name-Setup.exe"
  Assert-Signed $setup
  New-Item -ItemType Directory -Path $Output | Out-Null
  Copy-Item -LiteralPath $setup, (Join-Path $work "dist/$name.zip") -Destination $Output
} finally {
  Pop-Location
  $env:ELECTRON_BUILDER_NSIS_DIR = $nsis
  if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
Write-Output "Signed $($unsigned.Count) files and the installer for $Arch as $subject"
