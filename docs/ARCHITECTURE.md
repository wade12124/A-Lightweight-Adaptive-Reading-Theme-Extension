# Architecture

## Runtime contexts

The extension runs in three isolated contexts that share one source of truth for mode state (`shared.js`) and one storage area (`chrome.storage.local`).

```mermaid
flowchart LR
    subgraph Browser
        SW["Service worker\nbackground.js\n· daily alarms\n· schedule dispatch\n· side panel"]
        P["Panel\npanel.html/.js/.css\nbottom-sheet UI\nmode + schedule editor"]
        C["Content script\nshared.js + content.js + reading.css\nper page"]
    end
    S[("chrome.storage.local\nmode · schedule")]
    W[("Web page\nDOM")]
    SW <--> S
    P <--> S
    C <--> S
    C --> W
    SW -- "mode change" --> C
```

- **Service worker (`background.js`)** — owns timing: registers daily alarms, evaluates the schedule against the current time, and writes the resolved mode. No DOM access.
- **Content script (`content.js`)** — owns the page: reads the mode, runs the marking/readability engine, and reacts to mode changes and DOM mutations.
- **Panel (`panel.*`)** — bottom-sheet UI for manual mode selection and schedule editing; writes through to storage.

`shared.js` is the single source of truth for mode resolution (`effectiveMode`): one implementation, loaded by all three contexts, so manual override, schedule, and storage fallback can never disagree.

## The readability pipeline

Every scan round (full or incremental) runs a fixed sequence:

```mermaid
flowchart TD
    A["markContentCards\nsnapshot → clear → reset caches"] --> B["markShells\ncards · chips · dividers · borders\n+ collect hook candidates"]
    B --> C["applySiteRules\nper-site table (baidu / jzzglod / sina)"]
    C --> D["markLightInSubtrees\nlight surfaces inside marked subtrees"]
    D --> E["restoreMarks\nre-derive previous marks against current mode/background"]
    E --> F["markInverseHooks\nland collected hook candidates"]
    F --> G["tailSweepHooks\nre-derive existing display-class hooks\n(incremental rounds too)"]
```

**Foreground protection (the engine).** For every hook candidate:

1. Compute the **effective background** by walking up the DOM to the nearest opaque background color. Translucent layers are composed (single-level alpha compositing); image/gradient ancestors **stop the walk** — an unknowable background means "do not act", never "guess".
2. Compute WCAG contrast of the current foreground against that background. **Contrast ≥ 3 → do nothing.** The engine only intervenes when the page is actually unreadable.
3. Otherwise pick the best foreground from a fixed four-color palette (ink / light for text, dark-blue / light-blue for links) by maximum contrast; links whose best link color still fails fall back to the body-text pair.
4. Decisions are re-derived every round — including an incremental **tail sweep** over already-hooked elements — so late theme flips and lazy content self-correct within one round.

**Incremental scanning.** Mutations trigger a scan of *new subtrees only* (R11 narrow spec), with a one-shot delayed full re-scan as a safety net. Old markings are never cleared on the incremental path; the tail sweep re-validates existing hooks instead.

**Site rules.** A small built-in JSON table (`SITE_RULES`) handles the few pages where generic detection cannot see the problem: forced marking for hidden overlay panels (`includeSelectors`) and verified background overrides for decorated surfaces (`bgOverrideSelectors`). Rules are per-domain, hand-audited, and only ever *add* protection — the generic contrast gate still applies on top.

## Storage schema

Three keys in `chrome.storage.local` — no accounts, no sync, no telemetry:

| Key | Meaning |
| --- | --- |
| `readingMode` | `auto` / `dark` / `warm` / `off` — manual override |
| `schedule` | daily time ranges per mode for automatic switching |
| (derived) | `effectiveMode` = manual override → schedule → fallback, resolved in `shared.js` |

## Design decisions

- **Contrast-gated, palette-bound.** The engine never invents colors: it chooses among four fixed palette values, so the extension can never paint a page into something worse than its own palette.
- **Conservative on the unknowable.** Image and gradient backgrounds, non-parseable color functions (e.g. `oklch`), and sub-threshold opacity all resolve to "do not act". Missing protection is recoverable; wrong protection is a regression.
- **No attribute observers.** The engine deliberately does not watch attribute changes (a measured performance trade-off): class-level restyling is caught by the per-round tail sweep instead.
- **Local-first.** No account, no remote config, no analytics. Everything the extension knows lives in three storage keys on the device.
