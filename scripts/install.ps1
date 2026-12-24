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
  "assets",
  "bin"
)

foreach ($Item in $Items) {
  $Src = Join-Path $Root $Item
  if (Test-Path $Src) {
    $Dst = Join-Path $Target $Item
    if (Test-Path $Src -PathType Container) {
      New-Item -ItemType Directory -Force -Path $Dst | Out-Null
      Copy-Item -Path (Join-Path $Src "*") -Destination $Dst -Recurse -Force
      # Clean up any accidental nested duplicate folder from prior in-place copies
      $Nested = Join-Path $Dst $Item
      if (Test-Path $Nested -PathType Container) {
        Remove-Item -Recurse -Force $Nested -ErrorAction SilentlyContinue
      }
    } else {
      Copy-Item -Path $Src -Destination $Dst -Force
    }
  }
}

# Clean up legacy CLI files, redundant skills, and User PATH entry if present
$LegacySkillsDir = Join-Path $Target "skills"
if (Test-Path $LegacySkillsDir) {
  Remove-Item -Recurse -Force $LegacySkillsDir
}
$LegacyCliDir = Join-Path $Target "cli"
if (Test-Path $LegacyCliDir) {
  Remove-Item -Recurse -Force $LegacyCliDir
}
$TargetBin = Join-Path $Target "bin"
New-Item -ItemType Directory -Force -Path $TargetBin | Out-Null
$OverlayExe = Join-Path $TargetBin "agy-pet-overlay-win32-x64.exe"
if (-not (Test-Path $OverlayExe)) {
  $ReleaseUrl = "https://github.com/JunyoungShim/agy-pet/releases/latest/download/agy-pet-overlay-win32-x64.exe"
  Write-Host "Downloading prebuilt overlay (agy-pet-overlay-win32-x64.exe) from GitHub Releases ..."
  Invoke-WebRequest -Uri $ReleaseUrl -OutFile $OverlayExe -UseBasicParsing
}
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

# Signal active MCP server to relaunch overlay inside Antigravity's process tree
$McpPidFile = Join-Path $DataDir "mcp.pid"
$ReloadSignal = Join-Path $DataDir "reload.signal"
if (Test-Path $McpPidFile) {
  $McpPidRaw = (Get-Content $McpPidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
  $McpPid = 0
  if ($McpPidRaw -and [int]::TryParse($McpPidRaw.Trim(), [ref]$McpPid)) {
    $McpProc = Get-Process -Id $McpPid -ErrorAction SilentlyContinue
    if ($McpProc) {
      [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds().ToString() | Set-Content -Path $ReloadSignal -Encoding ASCII
      Write-Host "Signaled active MCP server (pid: $McpPid) to relaunch agy-pet overlay."
    }
  }
}

Write-Host "Done! Installed agy-pet plugin to $Target"
