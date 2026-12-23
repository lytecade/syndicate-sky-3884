# Syndicate Sky 3884

A retro-cyberpunk sci-fi space shooter inspired by *1942*, built with HTML5 Canvas and vanilla JavaScript.

## Overview

Pilot your fighter through 25 escalating waves of hostile corporate fleets rendered in the Chasm palette with a CRT scanline aesthetic. Chain enemy kills to build score multipliers, collect weapon upgrades, shields, and extra lives, and battle syndicate bosses every fifth wave—culminating in a three-boss finale on Wave 25.

The game uses a fixed 60Hz simulation loop and a dynamically scaled viewport canvas that adapts cleanly to desktop, mobile portrait, and mobile landscape screens. All sound effects are synthesized locally with the Web Audio API (zero external libraries or audio files), and high scores persist in your browser's `localStorage`.

### Key Features

- **25 waves & multi-boss finale**: Progress through waves of `basic`, `fast`, `tank`, `shooter`, and `zigzag` enemies, with boss encounters every 5th wave (1 boss on Waves 5/10, 2 on Waves 15/20, and 3 on Wave 25) leading to a Victory ending.
- **Power-ups, shields & combos**: Four escalating weapon power levels, 1-hit energy shields, extra lives (bonus points when maxed), and kill-chain combo multipliers up to 10×.
- **Desktop & mobile controls**: Normalized keyboard movement with speed boost on desktop; split-screen floating virtual analog stick and multi-touch fire button on touch devices.
- **Pause, auto-pause & high score persistence**: Pause anytime with `P` / `Esc` or the HUD button, automatic pause on tab hide, and live-updated high score saved in `localStorage`.
- **Self-contained Web Audio SFX**: Rate-limited cyberpunk sound engine featuring distinct level 1–4 weapon fire, boost whoosh/hum, enemy/boss hits and explosions, combo milestones, powerup pickups, shield break, player damage, wave clear, boss warning klaxon, multi-stage boss detonations, victory fanfare, and shutdown sequence, with a persisted mute toggle.
- **Zero external dependencies**: Pure HTML5, CSS, and vanilla JavaScript with an inline SVG favicon.

## File Structure

```text
syndicate-sky-3884/
├── index.html   # Viewport shell, HUD/pause/victory/game-over overlays, scanlines, and inline SVG favicon
├── game.js      # Fixed-60Hz game loop, waves/bosses, rendering, touch/keyboard input, and Web Audio SFX
├── .gitignore   # Git ignore rules for local tooling and test artifacts
└── README.md    # Project documentation
```

## How to Play

1. Open `index.html` in any modern web browser (or serve the directory locally via HTTP).
2. Click **Start** (or press **Space** / **Enter**) on the title screen to launch.
3. Move your spacecraft to dodge incoming enemy fire and fire continuously to clear each wave. Hold **Shift** on desktop for a speed boost.
4. Collect dropped **Power**, **Shield**, and **Life** pickups, and chain kills to push your combo multiplier up to 10×.
5. Survive boss encounters every 5th wave and defeat the Wave 25 trio to win.
6. Use **P** / **Esc** (or the HUD pause button) to pause and **M** (or the HUD mute button) to toggle audio.

### Controls

| Action | Keyboard | Mouse / Touch |
| --- | --- | --- |
| Start / Reboot | `Space` or `Enter` | On-screen button / Tap |
| Move spacecraft | `Arrow Keys` or `W A S D` | Drag left half (virtual analog stick) |
| Fire weapons | `Space` or `Z` | Tap or hold right half |
| Speed boost | `Shift` | — |
| Pause / Resume | `P` or `Esc` | HUD Pause button |
| Mute / Unmute SFX | `M` | HUD Mute button |

## Color Palette

This game strictly uses the **Chasm** palette (22 colors) from [Lospec](https://lospec.com/palette-list/chasm):

`#85daeb`, `#5fc9e7`, `#5fa1e7`, `#5f6ee7`, `#4c60aa`, `#444774`, `#32313b`, `#463c5e`, `#5d4776`, `#855395`, `#ab58a8`, `#ca60ae`, `#f3a787`, `#f5daa7`, `#8dd894`, `#5dc190`, `#4ab9a3`, `#4593a5`, `#5efdf7`, `#ff5dcc`, `#fdfe89`, `#ffffff`
