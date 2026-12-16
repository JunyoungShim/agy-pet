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

Write-Host "Done! Installed agy-pet plugin to $Target"
