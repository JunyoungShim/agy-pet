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
  "cli",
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

$TargetBin = Join-Path $Target "bin"
New-Item -ItemType Directory -Force -Path $TargetBin | Out-Null

$CmdWrapper = Join-Path $TargetBin "agy-pet.cmd"
@"
@echo off
node "%~dp0..\cli\agy-pet.mjs" %*
"@ | Set-Content -Path $CmdWrapper -Encoding ASCII

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
$Parts = @()
if ($UserPath) {
  $Parts = $UserPath -split ";" | Where-Object { $_ -and $_.Trim() -ne "" }
}
$AlreadyInPath = $Parts | Where-Object { $_.TrimEnd("\") -ieq $TargetBin.TrimEnd("\") }
if (-not $AlreadyInPath) {
  $NewPath = (@($Parts) + @($TargetBin)) -join ";"
  [Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
  $env:Path = "$env:Path;$TargetBin"
  Write-Host "Added $TargetBin to User PATH. Open a new terminal to use 'agy-pet'."
} else {
  Write-Host "$TargetBin is already in User PATH."
}

Write-Host "Done! Installed agy-pet plugin and 'agy-pet' CLI to $Target"
