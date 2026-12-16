---
name: hatch-pet
description: >-
  Create or import a custom desktop pet for Agy Pet using either a single
  transparent PNG image or per-state sprite sheets.
---

# Hatch a Custom Pet

Use this skill when the user wants to add their own custom pet character to `agy-pet`.

## Option 1: Single Image Mode (Recommended for quick custom pets)
1. If the user provides an image path, use it directly. If they ask you to create a new pixel-art character, generate a square transparent PNG (e.g., 64x64 or 128x128) using `image-generator` or a script, saving it to a temporary or workspace path.
2. Call `pet_add_custom` with:
   - `id`: lowercase kebab-case identifier (e.g., `shiba-inu`)
   - `name`: display name (e.g., `Shiba Inu`)
   - `mode`: `"single"`
   - `imagePath`: absolute path to the PNG file
   - `frameWidth` / `frameHeight`: `64` (or `48`/`32` depending on desired base size)
   - `select`: `true` (to switch immediately)

## Option 2: Spritesheet Mode (GPT Pets compatible style)
1. Prepare horizontal sprite sheets for `idle`, `working`, `needs_input`, `success`, `error`, and `sleeping`.
2. Call `pet_add_custom` with `mode: "spritesheet"`, `frameWidth`, `frameHeight`, and `states` mapping each state to `{ sprite: "<abs-path>", frames: <int>, fps: <int> }`.

After registering, confirm the new pet is active and remind the user they can also switch pets anytime via right-click on the floating pet.
