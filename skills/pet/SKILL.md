---
name: pet
description: >-
  Control the Agy Pet floating desktop companion: show, hide, check status,
  switch between built-in/custom pets, and adjust scale or display settings.
---

# Agy Pet Companion Control

Use the `agy-pet` MCP tools to manage the user's floating desktop pet:

- **Show / Launch pet**: Call `pet_show`.
- **Hide / Close pet**: Call `pet_hide`.
- **Check current state or active sessions**: Call `pet_status`.
- **List available pets** (built-in `pixel-bot`, `pixel-cat`, `pixel-slime`, plus custom pets): Call `pet_list`.
- **Switch pet**: Call `pet_select` with `petId`.
- **Update settings** (`scale`: 1/2/3, `showBubble`: boolean, `alwaysOnTop`: boolean, `sleepAfterSec`: number, `autoLaunch`: boolean): Call `pet_config`.

Keep responses brief and confirm the resulting pet state or setting change.
