# A Lightweight Adaptive Reading Theme Extension

[![CI](https://github.com/wade12124/A-Lightweight-Adaptive-Reading-Theme-Extension/actions/workflows/ci.yml/badge.svg)](https://github.com/wade12124/A-Lightweight-Adaptive-Reading-Theme-Extension/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/wade12124/A-Lightweight-Adaptive-Reading-Theme-Extension)](../../releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A Manifest V3 reading-theme extension for Xiaomi Browser (Android). It applies **warm** and **dark** reading themes to any website — and, unlike a plain color filter, it carries an **automatic readability engine** that keeps every text and link legible while the theme is active.

| Original | Dark | Warm | Panel |
| --- | --- | --- | --- |
| ![Original](docs/screenshots/r8-chinanews-off.png) | ![Dark](docs/screenshots/r8-chinanews-dark.png) | ![Warm](docs/screenshots/r8-chinanews-warm.png) | ![Panel](docs/screenshots/r8-chinanews-panel-drawer.png) |

*Real-device captures on a live news portal (www.chinanews.com.cn).*

## Core capabilities

1. **Warm / Dark dual reading themes** — two full theme families over the same page, switched instantly.
2. **Time-based automatic scheduling** — define daily time ranges per mode; the service worker resolves the schedule with daily alarms and switches on its own.
3. **DOM-level page-region recognition** — content cards, chips, dividers, borders, and light surfaces inside marked subtrees are detected structurally, not by URL patterns.
4. **Brightness & contrast-based foreground protection** — text and links are measured against their *effective* background (WCAG contrast); only unreadable combinations are re-colored, choosing the best of a fixed palette.
5. **Dynamic incremental scanning** — DOM mutations trigger a scan of new subtrees only, with a per-round tail sweep that re-validates existing fixes; late-loading and theme-flipping pages self-correct.
6. **Local-first, account-free architecture** — three storage keys on the device, no account, no sync, no telemetry, no remote config.

## How the readability engine works (short version)

1. Mark what can be themed: cards, chips, dividers, and borders are detected and re-themed.
2. For remaining text, compute the **effective background** by walking up the DOM to the nearest opaque background (translucent layers are composed; image/gradient backgrounds conservatively stop the walk).
3. Compute the contrast of the current foreground against that background. If it is already readable, do nothing.
4. Otherwise pick, from a small fixed palette, the foreground color with the best contrast — separate handling for body text and links, with a fallback tier when even the best palette color is not readable enough.
5. Re-check after every scan round, so late-loading content and theme flips are corrected without flicker.

Full details, context diagram, and design trade-offs: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Testing & quality

The repository treats the extension as an engineering artifact, not a code dump:

- **77 behavior assertions** (`tools/test-time-logic.cjs`) — the real `content.js` / `background.js` / `shared.js` sources are loaded into a VM sandbox and exercised: mode scheduling, marking correctness, contrast gating, background walk (including the conservative image-background stop), drawn-layer verification via `elementsFromPoint` with hard probe budgets, incremental tail sweep, migration-window rechecks (attribute-change re-derivation + deferred subtree rescan), site-rule audited openings, and cost guards.
- **19 static checks** (`tools/validate.py`) — manifest integrity, permission surface vs. actual API usage, icon presence, packaging rules, no remote code.
- **Reproducible packaging** (`tools/package.py`) — the ZIP derives its name from the manifest, refuses to overwrite a released version with different content, and round-trip re-validates the unpacked package. Rebuilding the release ZIP from source is **byte-identical** (same SHA-256).
- **CI on every push** — all of the above run in GitHub Actions: [![CI](https://github.com/wade12124/A-Lightweight-Adaptive-Reading-Theme-Extension/actions/workflows/ci.yml/badge.svg)](../../actions)

## Release

**[v1.3.14](../../releases/tag/v1.3.14)** — current stable (baseline promoted by the maintainer, 2026-12-06). Built and verified on a real device (cold install, hard identity gate on the effective running version, drawn-layer flips observed live, migration-window corrective rescan timed at ~1.1 s on a forced white-card, before/after contrast readings, perf red line ≤219 ms steady with this build measuring 7 ms on a news portal). Download the installable ZIP from the release page.

## Repository layout

```
extension/                  Extension source (manifest.json at this level)
  ├── manifest.json         MV3 manifest — name, permissions, content scripts
  ├── background.js         Service worker: alarms, schedule dispatch, side panel
  ├── content.js            Marking + readability engine (runs in the page)
  ├── shared.js             Single-source helpers shared by all contexts
  ├── panel.html/.js/.css   Bottom-sheet settings panel
  ├── reading.css           Theme rules (warm/dark, cards, hooks, per-mode)
  └── icons/                16/48/128 px icons
tools/
  ├── validate.py           Static gate (19 checks)
  ├── test-time-logic.cjs   65 behavior assertions (VM sandbox over real sources)
  └── package.py            Reproducible ZIP packaging + round-trip re-check
docs/
  ├── ARCHITECTURE.md       Contexts, pipeline diagram, design trade-offs
  ├── PM-Role-Definition-EN.md   How the multi-agent build/verify loop is governed
  └── screenshots/          Real-device captures (dark / warm / original / panel)
.github/workflows/ci.yml    CI: static gate + assertions + package round-trip
```

## Build & verify

Requirements: Python 3.10+ and Node 18+ on `PATH`.

```bash
cd tools
python validate.py ../extension     # 19 static checks
node test-time-logic.cjs            # 65 behavior assertions
python package.py                   # packs reading-helper-v<version>.zip + round-trip re-check
```

## Install for testing

- **Xiaomi Browser (Android):** place the packed ZIP on the device and import it via the browser's extension center.
- **Chromium desktop (development):** `chrome://extensions` → Developer mode → *Load unpacked* → select the `extension/` folder.

## License

Released under the [MIT License](LICENSE).
