$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Target = Join-Path $env:USERPROFILE ".gemini\config\plugins\agy-pet"
$DataDir = Join-Path $env:USERPROFILE ".gemini\config\plugin-data\agy-pet"

Write-Host "Installing agy-pet to $Target ..."
Stop-Process -Name "agy-pet-overlay*" -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300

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

# Auto-relaunch overlay if the plugin's MCP server is currently active
$McpPidFile = Join-Path $DataDir "mcp.pid"
$OverlayExe = Join-Path $TargetBin "agy-pet-overlay-win32-x64.exe"
$AssetsDir = Join-Path $Target "assets\pets"
if ((Test-Path $McpPidFile) -and (Test-Path $OverlayExe)) {
  $McpPidRaw = (Get-Content $McpPidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
  $McpPid = 0
  if ($McpPidRaw -and [int]::TryParse($McpPidRaw.Trim(), [ref]$McpPid)) {
    $McpProc = Get-Process -Id $McpPid -ErrorAction SilentlyContinue
    if ($McpProc) {
      Start-Process -FilePath $OverlayExe -ArgumentList @("--data-dir", $DataDir, "--assets-dir", $AssetsDir, "--parent-pid", $McpPid) | Out-Null
      Write-Host "Auto-relaunched agy-pet overlay (parent MCP pid: $McpPid)."
    }
  }
}

Write-Host "Done! Installed agy-pet plugin to $Target"
