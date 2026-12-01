$ErrorActionPreference = 'Stop'
$qa = Join-Path $env:RUNNER_TEMP 'guest-qa'
$old = Join-Path $qa 'old'
$patch = Join-Path $qa 'patch'
New-Item -ItemType Directory -Path $old, $patch | Out-Null

gh release download artcraft-v0.42.1 --repo $env:GITHUB_REPOSITORY --dir $old --pattern '*x64*.msi' --pattern '*x64-setup.exe'
if ($LASTEXITCODE) { throw 'Could not download base installers' }
gh release download $env:ARTCRAFT_RELEASE_TAG --repo $env:GITHUB_REPOSITORY --dir $qa --pattern '*.zip' --pattern '*x64-setup.exe'
if ($LASTEXITCODE) { throw 'Could not download patch and new NSIS reference' }
$zip = @(Get-ChildItem $qa -Filter '*.zip')
if ($zip.Count -ne 1) { throw 'Expected exactly one patch ZIP' }
Expand-Archive -LiteralPath $zip[0].FullName -DestinationPath $patch
$script = @(Get-ChildItem $patch -Recurse -Filter 'Update-ArtCraft.ps1')
if ($script.Count -ne 1) { throw 'Patch entry point missing' }

$oldMsi = (Get-ChildItem $old -Filter '*.msi').FullName
$oldMsiDir = Join-Path $old 'msi'
$extract = Start-Process msiexec -ArgumentList "/a `"$oldMsi`" /qn TARGETDIR=`"$oldMsiDir`"" -PassThru -Wait
if ($extract.ExitCode) { throw "Could not extract baseline MSI ($($extract.ExitCode))" }
$newNsis = (Get-ChildItem $qa -Filter '*x64-setup.exe').FullName
$oldNsis = (Get-ChildItem $old -Filter '*x64-setup.exe').FullName
$oldNsisDir = Join-Path $old 'nsis'
$newNsisDir = Join-Path $qa 'new-nsis'
foreach ($pair in @(@($oldNsis, $oldNsisDir), @($newNsis, $newNsisDir))) {
  & 7z x -y "-o$($pair[1])" $pair[0] 'artcraft.exe' | Out-Null
  if ($LASTEXITCODE) { throw 'Could not extract NSIS payload' }
}
function Find-Binary($directory) {
  $candidate = @(Get-ChildItem -LiteralPath $directory -Filter 'artcraft.exe' -File -Recurse)
  if ($candidate.Count -ne 1) { throw "Unexpected app executable count in $directory" }
  return $candidate[0]
}
foreach ($comparison in @(@($oldMsiDir, $env:ARTCRAFT_EXE), @($oldNsisDir, (Find-Binary $newNsisDir).FullName))) {
  $binary = Find-Binary $comparison[0]
  $before = (Get-FileHash -LiteralPath $binary.FullName).Hash
  $expected = (Get-FileHash -LiteralPath $comparison[1]).Hash
  & powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $script[0].FullName -InstallDir $binary.DirectoryName
  if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $binary.FullName).Hash -ne $expected) { throw 'Patched app differs from the new installer' }
  $backup = $binary.FullName + '.0.42.1.bak'
  if ((Get-FileHash -LiteralPath $backup).Hash -ne $before) { throw 'Backup differs from base' }
  & powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $script[0].FullName -InstallDir $binary.DirectoryName -Restore
  if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $binary.FullName).Hash -ne $before) { throw 'Restored app differs from the old installer' }
  Write-Host "Matched published app and restored original for $($comparison[0])"
}
