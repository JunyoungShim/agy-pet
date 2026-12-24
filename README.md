# agy-pet

A lightweight, cross-platform (**Windows / macOS / Linux**) floating desktop pet companion plugin for **Antigravity (`agy`)**.  
Like Codex / ChatGPT Pets, it displays real-time agent activity on a transparent overlay window with minimal resource usage.

> Antigravity(`agy`)용 크로스 플랫폼 초경량 데스크톱 플로팅 펫 플러그인입니다.

## Key Features

- **Real-time Agent Status & Context Bubbles** (`hooks.json`):
  - `needs_input` (Amber): Waiting for user input, manual sandbox approval, or plan review
  - `working` (Blue + shimmer): Shows active file/command summary (e.g., `Editing app.go...`, `Running npm test...`)
  - `success` (Green): Completed / ready for review (transitions to `idle` after 30s)
  - `error` (Red): Tool or execution error
  - `idle` / `sleeping`: Automatically sleeps after inactivity
- **Zero-Overhead Design**:
  - Hooks (`hooks/hook.mjs`): Zero external dependencies, exits immediately (0 MB resident memory)
  - Overlay (`overlay/`): Native OS WebView via Wails v2 + `fsnotify` event-driven updates (~0% idle CPU)
- **Built-in & Custom Pets**:
  - 4 built-in pixel pets: **`agy-arch` (Agy Arch, flagship default matching the plugin logo)**, `pixel-bot` (Agy Bot), `pixel-cat` (Agy Cat), `pixel-slime` (Agy Slime)
  - Upload a single transparent PNG or a multi-row sprite sheet (auto-sliced & mapped to states)
  - Official 9-row reference template PNG: [`assets/templates/agy-arch-template.png`](assets/templates/agy-arch-template.png) — see the [Custom Pet Guide](docs/custom-pet-guide.md) (with ready-to-copy AI prompts)
  - Interactive cursor-look & drag-dangle animations, real-time scale slider (`50%–300%`)
- **Multi-Language & Theme**:
  - Header language switcher: **Auto / 한국어 / English / 日本語 / 中文**
  - Automatic **Light / Dark** theme matching your OS (`prefers-color-scheme`)
  - Multi-monitor aware positioning and centered Settings/Stats panel
- **Local Activity Stats**:
  - Tracks daily & 7-day turns, tool calls, active minutes, and top tools locally (zero token usage)

## Quick Install (Zero Build Required)

Clone the repository and run the installer for your OS. If a prebuilt binary for your OS/architecture is not in `bin/`, the installer automatically downloads it from [GitHub Releases](https://github.com/JunyoungShim/agy-pet/releases/latest).

**Windows (PowerShell):**
```powershell
git clone https://github.com/JunyoungShim/agy-pet.git
cd agy-pet
.\scripts\install.ps1
```

**macOS / Linux:**
```bash
git clone https://github.com/JunyoungShim/agy-pet.git
cd agy-pet
chmod +x scripts/install.sh
./scripts/install.sh
```

Installed to: `~/.gemini/config/plugins/agy-pet/`

## Usage

- **Automatic Launch**: Enable **Agy Pet** in Antigravity's **Plugins** manager — the pet appears automatically with zero token usage, and closes when disabled or when Antigravity exits.
- **Stats & Settings**: Click or right-click the pet to open the menu (`Stats` / `Settings`).
- **Chat Commands (~14 tokens)**: Ask *"List available pets"*, *"Switch to pixel-cat"*, or *"Add a custom pet"* (powered by only 3 lazy-loaded MCP tools: `pet_list`, `pet_select`, `pet_add_custom`).

## Custom Pet Reference Template

Use our flagship **Agy Arch** 9-row template as a visual reference or upload it directly in Settings:

![Agy Arch 9-Row Template](assets/templates/agy-arch-template.png)

Full row standard (`idle`, `walk_left`, `walk_right`, `drag`, `success`, `look`, `working`, `needs_input`, `sleeping`) and copy-paste AI prompts are in [docs/custom-pet-guide.md](docs/custom-pet-guide.md).

## Building from Source (Optional)

Requires [Go](https://go.dev/) 1.22+ and [Wails v2](https://wails.io/):

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@latest
cd overlay
wails build
```

Place the built binary in `bin/` using the naming convention:
- Windows (x64): `bin/agy-pet-overlay-win32-x64.exe`
- macOS (Apple Silicon): `bin/agy-pet-overlay-darwin-arm64`
- macOS (Intel): `bin/agy-pet-overlay-darwin-x64`
- Linux (x64): `bin/agy-pet-overlay-linux-x64`

## Roadmap

- **Official Antigravity Quota (%) Integration**: Antigravity Desktop App does not yet expose a public plugin API for account Weekly / 5h quota percentages. Once an official API is available, it will be integrated into the Stats tab.

## License

[MIT](LICENSE)
