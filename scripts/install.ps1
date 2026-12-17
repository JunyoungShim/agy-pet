$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Target = Join-Path $env:USERPROFILE ".gemini\config\plugins\agy-pet"

Write-Host "Installing agy-pet to $Target ..."
New-Item -ItemType Directory -Force -Path $Target | Out-Null

$Items = @(
  "plugin.json",
  "hooks.json",
  "mcp_config.json",
  "README.md",
  "hooks",
  "server",
  "skills",
  "assets",
  "bin"
)

foreach ($Item in $Items) {
  $Src = Join-Path $Root $Item
  if (Test-Path $Src) {
    $Dst = Join-Path $Target $Item
    if (Test-Path $Dst) {
      Remove-Item -Recurse -Force $Dst
    }
    Copy-Item -Recurse -Force $Src $Dst
  }
}

# Clean up legacy CLI files and User PATH entry if present
$LegacyCliDir = Join-Path $Target "cli"
if (Test-Path $LegacyCliDir) {
  Remove-Item -Recurse -Force $LegacyCliDir
}
$TargetBin = Join-Path $Target "bin"
$LegacyCmd = Join-Path $TargetBin "agy-pet.cmd"
if (Test-Path $LegacyCmd) {
  Remove-Item -Force $LegacyCmd
}

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($UserPath) {
  $Parts = $UserPath -split ";" | Where-Object { $_ -and $_.Trim() -ne "" }
  $Filtered = @($Parts | Where-Object { $_.TrimEnd("\") -ine $TargetBin.TrimEnd("\") })
  if ($Filtered.Count -ne $Parts.Count) {
    [Environment]::SetEnvironmentVariable("Path", ($Filtered -join ";"), "User")
    Write-Host "Removed $TargetBin from User PATH."
  }
}

Write-Host "Done! Installed agy-pet plugin to $Target"
