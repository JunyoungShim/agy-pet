# agy-pet

Antigravity(`agy`)용 **크로스 플랫폼(Windows / macOS / Linux) 초경량 데스크톱 플로팅 펫 플러그인**입니다.  
Codex / ChatGPT Pets처럼 에이전트의 실시간 작업 상태를 바탕화면 위 투명 창으로 보여줍니다.

## 주요 특징

- **실시간 에이전트 상태 표시** (`hooks.json` 기반):
  - `needs_input`: 사용자 확인/승인 대기 (`ask_question`)
  - `working`: 코드 작성(`coding`), 터미널(`terminal`), 파일 탐색(`reading`), 추론(`thinking`)
  - `success`: 작업 완료 (리뷰 대기, 30초 후 자동 `idle`)
  - `error`: 툴/실행 오류 발생
  - `idle` / `sleeping`: 무활동 시 자동 수면 전환
- **초경량 리소스**:
  - 훅(`hooks/hook.mjs`): 외부 의존성 0개, 실행 후 즉시 종료(상주 메모리 0MB)
  - 오버레이(`overlay/`): Wails v2 (OS 내장 WebView2 / WKWebView / WebKitGTK) + `fsnotify` 파일 감시로 Idle CPU ~0%
- **기본 펫 3종 내장**:
  - `pixel-bot` (Agy Bot)
  - `pixel-cat` (Agy Cat)
  - `pixel-slime` (Agy Slime)
- **커스텀 펫 추가**:
  - **간편 모드**: 투명 PNG 1장만 등록하면 상태별 애니메이션 자동 적용
  - **스프라이트 시트 모드**: 상태별 PNG 시트(`pet.json`) 지원
  - 채팅에서 `/pet` 또는 *"커스텀 펫 추가해줘"*로 바로 등록 가능 (`skills/hatch-pet/SKILL.md`)

## 설치 및 빌드

### 1. 오버레이 바이너리 빌드 (각 OS에서 1회)
[Go](https://go.dev/)와 [Wails v2](https://wails.io/)가 필요합니다.

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@latest
cd overlay
wails build
```

빌드된 바이너리를 `bin/` 폴더에 OS/아키텍처 규칙에 맞춰 복사합니다:
- Windows (x64): `bin/agy-pet-overlay-win32-x64.exe`
- macOS (Apple Silicon): `bin/agy-pet-overlay-darwin-arm64`
- macOS (Intel): `bin/agy-pet-overlay-darwin-x64`
- Linux (x64): `bin/agy-pet-overlay-linux-x64`

### 2. Antigravity 플러그인 설치

**Windows (PowerShell):**
```powershell
.\scripts\install.ps1
```

**macOS / Linux:**
```bash
chmod +x scripts/install.sh
./scripts/install.sh
```

설치 경로: `~/.gemini/config/plugins/agy-pet/`

## 플러그인 Enable / Disable 자동 연동 (권장)

Antigravity의 **Plugins** 메뉴에서 **Agy Pet**을 `Enable` 하면 펫이 자동으로 나타나고, `Disable` 하거나 Antigravity를 종료하면 펫도 자동으로 종료됩니다 (토큰 소모 0).

## CLI 커맨드 (`agy-pet`, 선택용 보조 유틸리티)

설치 스크립트가 `agy-pet` 커맨드를 함께 등록합니다 (Windows: User `PATH` 자동 추가, macOS/Linux: `~/.local/bin/agy-pet`).

```bash
agy-pet on               # 펫 켜기 (visible=true + 오버레이 실행)
agy-pet off              # 펫 끄기 (visible=false + 오버레이 종료)
agy-pet toggle           # 켜기/끄기 전환
agy-pet list             # 기본 3종 + 커스텀 펫 목록
agy-pet select pixel-cat # 펫 교체
agy-pet scale 2          # 배율 설정 (1, 2, 3)
agy-pet status           # 현재 상태 및 실행 여부 확인
```

## 커스텀 펫 `pet.json` 포맷

### 간편 모드 (이미지 1장)
```json
{
  "id": "my-dog",
  "name": "My Dog",
  "mode": "single",
  "image": "pet.png",
  "frameWidth": 64,
  "frameHeight": 64
}
```

### 스프라이트 시트 모드
```json
{
  "id": "pixel-bot",
  "name": "Agy Bot",
  "mode": "spritesheet",
  "frameWidth": 32,
  "frameHeight": 32,
  "states": {
    "idle":        { "sprite": "idle.png",        "frames": 4, "fps": 2 },
    "working":     { "sprite": "working.png",     "frames": 4, "fps": 6 },
    "needs_input": { "sprite": "needs_input.png", "frames": 4, "fps": 6 },
    "success":     { "sprite": "success.png",     "frames": 4, "fps": 5 },
    "error":       { "sprite": "error.png",       "frames": 2, "fps": 4 },
    "sleeping":    { "sprite": "sleeping.png",    "frames": 2, "fps": 1 }
  }
}
```
