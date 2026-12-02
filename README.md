# A Lightweight Adaptive Reading Theme Extension

A Manifest V3 reading-theme extension for Xiaomi Browser (Android). It applies **warm** and **dark** reading themes to any website — and, unlike a plain color filter, it carries an **automatic readability engine** that keeps every text and link legible while the theme is active.

> This repository is the contest entry for the Xiaomi Browser extension program. Every feature below was verified on a real device: cold install, mode switching, off-state cleanup, and on-page contrast readings.

## Features

- **Four reading modes** — Off / Warm / Dark / Auto. Auto switches by a user-defined daily schedule (stored locally).
- **Bottom-sheet panel** — tap the extension icon to open the settings panel from the bottom of the screen; set the mode or the schedule there.
- **Works on every site** — content scripts match all `http`/`https` pages; nothing is per-site opt-in.
- **Automatic readability protection** — in Warm/Dark modes the engine checks each text and link against its *effective* background (including layered and translucent backgrounds) and, only when the contrast is too low, re-derives a readable foreground color from a small fixed palette. Text that is already readable is left untouched.
- **Handles the hard cases** — colored backgrounds (e.g. red navigation bars), mid-tone gray/orange fills, site-native text colors clashing with the global theme, and hidden overlay panels are all covered; a small per-site rule table handles the few stubborn pages.
- **Clean switching** — theme changes do not flicker or lose markings; turning the extension off restores the original page completely.

## How the readability engine works (short version)

1. Mark what can be themed: content cards, chips, dividers, and borders are detected and re-themed.
2. For remaining text, compute the **effective background** by walking up the DOM to the nearest opaque background (translucent layers are composed; image/gradient backgrounds conservatively stop the walk).
3. Compute the contrast of the current foreground against that background. If it is already readable, do nothing.
4. Otherwise pick, from a tiny fixed palette, the foreground color with the best contrast — separate handling for body text and links, with a fallback tier when even the best palette color is not readable enough.
5. Re-check after every scan round, so late-loading content and theme flips are corrected without flicker.

## Repository layout

```
extension/                  Extension source (manifest.json at this level)
  ├── manifest.json         MV3 manifest — name, permissions, content scripts
  ├── background.js         Service worker: alarms, side panel, mode scheduling
  ├── content.js            Marking + readability engine (runs in the page)
  ├── shared.js             Single-source helpers shared by all contexts
  ├── panel.html/.js/.css   Bottom-sheet settings panel
  ├── reading.css           Theme rules (warm/dark, cards, hooks, per-mode)
  └── icons/                16/48/128 px icons
tools/
  ├── validate.py           Static gate: manifest, permissions, packaging rules
  ├── test-time-logic.cjs   65 behavior assertions run against the real source in a VM sandbox
  └── package.py            Packs the ZIP (manifest at root) + round-trip re-check
docs/
  └── PM-Role-Definition-EN.md   How the multi-agent build/verify loop is governed
```

## Build & verify

Requirements: Python 3.10+ and Node 18+ on `PATH`.

```bash
cd tools
python validate.py ../extension     # 19 static checks
node test-time-logic.cjs            # 65 behavior assertions
python package.py                   # packs reading-helper-v<version>.zip + round-trip re-check
```

The packer derives the output name from `manifest.json`, refuses to overwrite an existing release with different content, and re-validates the unpacked ZIP before reporting success.

## Install for testing

- **Xiaomi Browser (Android):** place the packed ZIP on the device and import it via the browser's extension center.
- **Chromium desktop (development):** `chrome://extensions` → Developer mode → *Load unpacked* → select the `extension/` folder.

## License

Released under the [MIT License](LICENSE).
