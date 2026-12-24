$ErrorActionPreference = "Stop"

$Repo = "JunyoungShim/agy-pet"
$Ref = if ($env:AGY_PET_REF) { $env:AGY_PET_REF } else { "main" }
$Target = Join-Path $env:USERPROFILE ".gemini\config\plugins\agy-pet"
$DataDir = Join-Path $env:USERPROFILE ".gemini\config\plugin-data\agy-pet"

$TempDir = $null
$Root = $null

if ($PSScriptRoot) {
  $CandidateRoot = Split-Path -Parent $PSScriptRoot
  if (Test-Path (Join-Path $CandidateRoot "plugin.json")) {
    $Root = $CandidateRoot
  }
}

try {
  if (-not $Root) {
    $TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("agy-pet-install-" + [Guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Force -Path $TempDir | Out-Null
    $ArchiveZip = Join-Path $TempDir "agy-pet.zip"
    $ArchiveUrl = "https://github.com/$Repo/archive/refs/heads/$Ref.zip"
    Write-Host "Downloading agy-pet source ($Ref) from GitHub ..."
    Invoke-WebRequest -Uri $ArchiveUrl -OutFile $ArchiveZip -UseBasicParsing
    Expand-Archive -Path $ArchiveZip -DestinationPath $TempDir -Force
    $Extracted = Get-ChildItem -Path $TempDir -Directory | Where-Object {
      Test-Path (Join-Path $_.FullName "plugin.json")
    } | Select-Object -First 1
    if (-not $Extracted) {
      throw "Could not find plugin.json inside downloaded archive."
    }
    $Root = $Extracted.FullName
  }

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
    $ReleaseUrl = "https://github.com/$Repo/releases/latest/download/agy-pet-overlay-win32-x64.exe"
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
} finally {
  if ($TempDir -and (Test-Path $TempDir)) {
    Remove-Item -Recurse -Force $TempDir -ErrorAction SilentlyContinue
  }
}
