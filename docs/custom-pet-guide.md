# Custom Pet Spritesheet Guide / 커스텀 펫 제작 가이드

`agy-pet` supports both **single transparent PNGs** and **multi-row spritesheets** uploaded directly from the **Settings** panel (`+ Add Custom Pet`).

![Agy Arch 9-Row Reference Template](../assets/templates/agy-arch-template.png)

> The image above (`assets/templates/agy-arch-template.png`) is the official **9-row reference template** matching our flagship pet **Agy Arch** (`agy-arch`). You can even upload it directly in Settings to test the auto-slicer!

---

## 1. File Requirements / 기본 파일 규칙

- **Format**: Transparent RGBA PNG (`.png`)
- **Layout**: **1 row = 1 motion**, frames arranged **left → right**
- **Spacing**: At least **6 px transparent margin** between rows and frames (each row can have a different frame count)
- **Recommended frame size**: **64×64 to 128×128 px** square per frame

---

## 2. Official Row Standard / 표준 행(Row) 규격

### Standard 9-Row Layout (Recommended)

| Row | State Key | Motion | Frames | Description |
| :---: | :--- | :--- | :---: | :--- |
| **1** | `idle` | Default idle | 4–6 | Gentle breathing / blinking loop (required) |
| **2** | `walk_left` | Walk left | 4–8 | Stepping left (plays in ambient cycle) |
| **3** | `walk_right` | Walk right | 4–8 | Stepping right (plays in ambient cycle) |
| **4** | `drag` | Drag / grabbed | 2–4 | Dangling / kicking loop when dragging the pet |
| **5** | `success` | Task done / happy | 4–6 | Celebration jump (completion + ambient cycle) |
| **6** | `look` | Cursor gaze | 5–7 | Center, far-left, up-left, slight-left, slight-right, far-right |
| **7** | `working` | Working / thinking | 4–6 | Coding, running commands, or thinking loop |
| **8** | `needs_input` *(+ `error`)* | Approval / alert / error | 4–6 | Waving / startled alert for yellow & red bubbles |
| **9** | `sleeping` | Sleeping | 2–6 | Resting / dozing loop when inactive |
| **10+** | `motion_*` *(optional)* | Extra ambient | Any | Extra playful motions played occasionally when idle |

### Extended 10-Row Layout (Separate `needs_input` & `error`)

If you want distinct animations for **Approval Request** and **Error**:
- **Row 8**: `needs_input` (attention / waving)
- **Row 9**: `error` (shocked / shaking)
- **Row 10**: `sleeping` (sleeping)

*(Single PNGs and shorter 2–8 row sheets also work automatically via fallback mapping.)*

---

## 3. Ready-to-Copy AI Prompt / AI 생성용 프롬프트

### 한국어 (Gemini / 이미지 생성기용)
```text
투명 배경(RGBA PNG)의 데스크톱 펫 스프라이트 시트를 만들어줘.
캐릭터: [여기에 원하는 캐릭터 특징 입력]
규칙:
- 1행 = 1모션, 각 프레임은 왼쪽에서 오른쪽으로 정렬
- 프레임 간 및 행 간 투명 여백 16px 이상 유지
- 모든 행에서 캐릭터의 비율, 색감, 그림체 완전히 통일
- 텍스트, 격자선, 배경색 절대 넣지 않기

행 구성 (총 9행):
1행 (4프레임): 기본 대기(idle) - 살짝 들썩이며 눈 깜빡임
2행 (4프레임): 왼쪽으로 이동(walk_left)
3행 (4프레임): 오른쪽으로 이동(walk_right)
4행 (4프레임): 잡혔을 때(drag) - 매달려서 발을 동동 구름
5행 (4프레임): 완료/기쁨(success) - 점프하며 웃는 표정
6행 (6프레임): 시선 따라보기(look) - 정면, 왼쪽 끝, 왼쪽 위, 살짝 왼쪽, 살짝 오른쪽, 오른쪽 끝
7행 (4프레임): 작업/생각 중(working) - 집중하는 모션
8행 (4프레임): 권한 요청/확인 필요(needs_input) - 손 흔들며 부르거나 놀라는 모션
9행 (4프레임): 수면(sleeping) - 눈 감고 꾸벅꾸벅 조는 모션
```

### English
```text
Create a transparent RGBA PNG desktop pet sprite sheet.
Character: [Describe your character here]
Rules:
- 1 row = 1 motion, frames arranged left to right
- Keep at least 16px transparent gap between frames and rows
- Keep consistent proportions, colors, and style across every row
- No text, no grid lines, no background color

Row layout (9 rows total):
Row 1 (4 frames): idle - subtle breathing and blinking
Row 2 (4 frames): walk_left - walking to the left
Row 3 (4 frames): walk_right - walking to the right
Row 4 (4 frames): drag - grabbed/dangling and kicking legs
Row 5 (4 frames): success - happy jump / celebration
Row 6 (6 frames): look - gaze angles (center, far-left, up-left, slight-left, slight-right, far-right)
Row 7 (4 frames): working - focused working/thinking loop
Row 8 (4 frames): needs_input - attention/waving/startled alert
Row 9 (4 frames): sleeping - eyes closed, resting gently
```
