# Mee JARVIS — Design (Calm: dark-navy hologram, 3D energy core, orbits)

One visual language for every screen: a deep-navy night sky, one electric-blue energy source in the
middle, and everything else (cards, pages, dialogs) is quiet glass that orbits around it.
The core is the hero. Nothing else may be brighter, louder or more colourful than the core.

Source of truth in code: `renderer/ui/calm.css` (tokens + components, all under `html[data-style="calm"]`),
`renderer/ui/holo-state.js` (core states), `scripts/holo-core/entry.js` (WebGL core), `renderer/ui/orbits.js`.
The HUD style is a separate look and must stay untouched.

## 1. Principles

1. **Core first.** Cards, pages and dialogs are glass in the same navy; they never glow brighter than the core.
2. **Light, not paint.** Surfaces are translucent navy with hairline blue edges. No solid grey, no flat fills.
3. **One accent.** Electric blue is the only accent. Orange only means "working / needs you". Red only means error.
4. **Calm motion.** Slow, eased, never mechanical. Motion carries meaning (state), not decoration.
5. **Text stays readable.** ≥ 4.5:1 contrast for text; lines and marks may be quieter.
6. **Thai first.** UI text is Thai; small technical labels are Latin caps with wide tracking.

## 2. Colour

Ratio on screen: ~75 % navy · ~18 % blue · ~7 % orange.

| Token | Value | Use |
|---|---|---|
| `--bg-0` | `#020711` | page background |
| `--bg-1` / `--bg-2` | `#071329` / `#0A1B32` | gradients, raised areas |
| `--surface-solid` | `#08172B` | opaque panels, table heads, select menus |
| `--surface-raised` | `#0C2039` | raised controls |
| `--panel-bg` | `rgba(5,14,30,.45)` | glass panels (cards) |
| `--pop-bg` | `rgba(6,17,36,.97)` | popovers, tooltips, menus |
| `--scrim` | `rgba(2,7,17,.72)` | behind modals |
| `--text-1` | `#DCEBFF` | primary text |
| `--text-2` / `--text-3` | `#A6B9D0` / `#8194AD` | secondary / muted text |
| `--muted` | `#465A73` | lines, marks, placeholders only |
| `--accent` | `#20B8FF` | active, focus, links, primary buttons |
| icy cyan | `#70DFFF` | headings, active labels, edge highlights |
| deep blue | `#087BFF` | glow base, primary button fill |
| `--orange` | `#FF9B45` | working, waiting for you, warning |
| `--orange-hot` | `#FF741C` | live recording, strong warning |
| `--error` | `#FF7A5C` | errors in UI chrome (restrained orange-red) |

Lines: `--panel-line` blue 12 %, `--panel-line-2` blue 22 %, hover `--border-hover` blue 34 %.

**Colour meaning (core and UI alike)**
- Blue / cyan = normal.
- Orange = active or processing (THINKING, a background task running, mic live). Never idle.
- Red = errors only. In the 3D core the red-orange gradient on the bands is energy mixed into the hologram, not a state.
- Orange is not used as decoration in STANDBY chrome (labels, lines stay blue); the outer-orbit trails are the one existing exception.

## 3. Type

| Role | Font | Size / tracking |
|---|---|---|
| Wordmark J.A.R.V.I.S | Rajdhani 300 | 40 px, 0.52 em |
| State label (STANDBY…) | Rajdhani 500 | 13 px, 0.42 em, icy cyan |
| Timer | Rajdhani 300 | 15 px, 0.12 em |
| Page titles | Rajdhani 500 | 18 px, 0.3 em |
| Card labels, section heads | Rajdhani 500 | 12 px, 0.12–0.24 em, caps |
| Menu items | Rajdhani | 15 px, 0.24 em |
| Reading text (Thai/Latin) | IBM Plex Sans Thai (Looped for display) | 13–15 px |
| Numbers, code, clock | monospace | as needed |

Rules: caps + tracking only for short Latin labels. Thai text is never letter-spaced and never caps.

## 4. Surfaces (four, no more)

1. **Page** — navy atmosphere: `--tech-grid` (48 px, 2.5 % blue) + a soft blue radial at the top + `#050B18 → #020711`.
2. **Frosted glass** — one recipe for cards, panels, menus, dialogs, notices, tooltips: tint
   `--glass-bg` / `--glass-pop` (cool white 11–16 % → navy), `backdrop-filter: blur(26px) saturate(1.6)`, 1 px light rim
   `--glass-rim`, bright top edge, soft drop shadow (`--glass-shadow`). Cards radius 18 px, no chamfer. Low quality: no blur, denser tint.
3. **Popover / modal** — `--pop-bg` or a `rgba(10,27,50,.96) → rgba(6,17,36,.97)` gradient, border `--panel-line-2`,
   radius 8–10 px, shadow `0 12px 32px #0008` (modals `0 24px 64px #0008` + blue glow 8–10 %).
4. **Scrim** — `--scrim` behind modals and the drop overlay.

Radius: controls 6 px · notices 8 px · modals and menus 10 px · satellites and pills fully round.

## 5. The core and orbits

> **Locked.** The ribbon core and the orbits below are final. This document only describes them as they are;
> new work must not change their design (shape, count, colours, motion).

> **Exception, by the owner's request: the HUD orb's listening / speaking loop** (`scripts/hud-design`, the
> full-screen HUD). While listening or speaking, the energy ring pops open and settles, the tick and calibration
> rings follow its size, and the data ring and far streaks brighten and fade, as measured frame by frame from the
> reference clip (`renderer/ui/orb-loop.js`, a 9.67 s loop that restarts each time listening / speaking begins).
> The ring and ticks also follow the loudness of the voice, and the values are eased, so nothing jumps. The four orbit
> needles and the dashed ring hop between the four corners (one 90° step per beat, four
> beats a round). While speaking they open wide (12 % further out) and stand still on a corner. The four
> needles stop only on the four diagonal corners (never on the cross), in every look. In the other looks (idle,
> thinking, working, error) the rest of the orb is as before. Reduced motion turns the loop off.

- **Core (WebGL):** 4 holographic ribbons (thin strands + dots, bright rims, soft interior, twisting so the width
  varies) overlapping into a sphere; 3 faint orbit lines; sparse particle halo; the wordmark sits in front.
  Blue with a red-orange gradient along part of each ribbon. Additive blending; glow stays tight to the strands.
- **Centre stays clear:** anything the 3D core draws behind the wordmark, state label and timer fades to ~20 %.
- **States** (`holo-state.js`): STANDBY slow and dim, breathing · LISTENING brighter, follows the mic ·
  THINKING fastest, orange accents · SPEAKING follows the TTS level · ERROR dim, red tint. Changes blend over
  ~0.5 s ease-in-out; real audio is the only thing that makes it react.
- **Orbits (galaxy rings):** three wide tilted ellipses (rx 470 / 602 / 735), 1 px, blue 16 % (back half) and
  26 % (front half); the outer one is dotted with a fine dotted companion. They are backdrop: they must never
  compete with the core. One satellite per card, evenly spaced; the back half passes behind the core, the front
  half in front.
- **Satellite:** 13 px ring, glow `#70DFFF → #20B8FF`, icon stroke `#9FE6FF`, label Rajdhani 12 px 0.22 em at 62 %
  (100 % on hover / open). Hit target 44 px. Trails are blue on the two inner orbits and warm on the outer one.
  A data update gives one warm pulse (`sat-ping`). Open = filled blue 28 % + brighter ring.

## 6. Cards

A card is a glass panel that unfolds from its satellite (no leader line while orbital).
- Surface: Panel (glass). Frame hairline `--panel-line`, hover `--border-hover`; corner accents `rgba(112,223,255,.55)` 1 px.
- Header: icon (cyan 60 %, 1.25 px stroke) + label (Rajdhani 12 px, 0.24 em, `--text-2`) + a gradient rule
  (`blue 22 % → 4 %`). Close × only on hover.
- Value: `--text-1`, one large size per card; unit smaller and `--text-3`.
- Data marks: 2 px progress lines, 4 px dots, 2 px bars (latest bar `--accent`), 1.5 px waveform. Blue by default.
- Live signals: mic live and recording use orange; a running task uses orange; nothing else does.
- Motion: fold/unfold along the satellite path, 250–400 ms, `var(--ease)`; reduced motion = fade + scale only.

## 7. Components

- **Buttons:** 32 px high (small 26), radius 6, 1 px `--panel-line-2`, text `--text-2`. Hover: border blue 40 %,
  fill blue 6 %. Primary: blue gradient fill, border blue 55 %, soft glow. Danger: orange text/border.
  Toggle on: cyan text, blue 10 % fill. Disabled 38 %.
- **Inputs:** `rgba(3,10,22,.6)`, 1 px `--panel-line-2`, radius 6. Focus: border blue 70 % + `--glow-focus`
  (3 px blue 16 %). Placeholder `--muted`. Inputs inside the composer are borderless.
- **Tabs:** whole labels (wrap, never cut), thin 1 px indicator `#20B8FF` with a faint glow.
- **Menu:** glass panel, items Rajdhani 15 px; hover = blue gradient from the left + 2 px blue left edge.
- **Notices:** pop surface, 2 px left edge: blue (info) · orange (warning) · `--error` (error).
- **Pills / chips:** round, 1 px `--panel-line-2`; on = cyan text + blue 10 % fill + soft glow.
- **Conversation:** user line on a faint blue glass strip (radius 8/8/2/8); JARVIS text with a 1 px blue left rule;
  code blocks `rgba(2,7,17,.8)`; the composer is a terminal in the hologram (focus glow 16–24 px blue).
- **Empty states:** a small glowing ring above one clear Thai line.
- **Focus:** 1 px `rgba(112,223,255,.8)` outline, 2 px offset. Selection blue 32 %.
- **Scrollbars:** thumb blue 16 % (30 % hover).

## 8. Motion

| Use | Duration | Notes |
|---|---|---|
| Controls (hover, press) | 150–250 ms | `var(--ease)` |
| Panels, cards, pages | 250–400 ms | fade + 6 px rise + scale 0.985 |
| Core state change | ~500 ms | ease-in-out, never abrupt |
| Core idle | breathing 4 s | opacity 0.5–0.7 |
| Boot | ≈ 2.8 s | stars → orbits → core → text |

Respect `prefers-reduced-motion` and the in-app Motion setting: rotation, breathing and travelling particles stop;
brightness and colour stay. Keep 60 fps: `requestAnimationFrame`, no full re-renders, CSS transitions for UI.

## 9. Writing the next component

1. Start from a surface in §4; pick radius from §4.
2. Colours only from §2 tokens; no new hex values in components.
3. Label = Rajdhani caps tracked; body = Plex Sans Thai.
4. Orange only for working / needs-you; red only for errors.
5. Add the rule under `html[data-style="calm"]` in `calm.css`; do not edit the HUD rules.
6. Check at 1366×768 and 1920×1080, with reduced motion on, and that contrast stays ≥ 4.5:1.

## 10. Layout (1920 × 1080 stage, scaled to the window)

The Home screen is one stage, like a hero section: chrome pinned to the edges, the core in the middle,
everything else floating around it. Nothing scrolls on Home.

```
┌─ toolbar (top-left)                              clock + system line (top-right) ─┐
│ ┌──────────────┐                                              ┌──────────────┐ │
│ │ LAST REPLY   │         ·  satellites on 3 orbits  ·         │ LATENCY      │ │
│ ├──────────────┤      ┌────── core: ribbons + wordmark ─┐     ├──────────────┤ │
│ │ MIC          │      │  J.A.R.V.I.S / STANDBY / timer  │     │ TTS          │ │
│ ├──────────────┤      └─────────────────────────────────┘     ├──────────────┤ │
│ │ STEP         │                                              │ TOKENS       │ │
│ ├──────────────┤                                              ├──────────────┤ │
│ │ CAMERA       │                                              │ EDITING      │ │
│ └──────────────┘                                              └──────────────┘ │
│ key hints (bottom-left)        background-task panel (bottom-centre)             │
└──────────────────────────────────────────────────────────────────────────────────┘
```

Cards form two frosted-glass columns (3 and 59, 18 cells = 432 px wide, rows 4–34), mirrored around the core.
The orbits and satellites pass behind the glass; a satellite under an open card stays visible (blurred) but
is not clickable. `ui/layout.js` holds the grid positions.

| Zone | Position | Rule |
|---|---|---|
| Toolbar | top-left, 40 px inset | menu · sound · hands-free · model; 40 px glass squares, 8 px gap |
| Clock / system line | top-right, 40 px inset | monospace, `--text-3`, 11–12 px; never interactive |
| Core | centre (960, 540) | the only large element; text over it stays clear |
| Satellites + cards | orbits around the core | one card open per satellite; cards never cover the wordmark |
| Key hints | bottom-left | Rajdhani caps 11 px, `--text-3` at 60 % |
| Background tasks | bottom-centre | glass strip, one line of status, grows only when a task runs |
| Corner brackets | 4 corners, 16 px inset | 1 px blue 20 %; purely framing |

Spacing scale: 4 · 8 · 12 · 16 · 24 · 32 · 48. Edge inset 40 px (24 px under 1366 wide). Reading pages
(settings, activity, conversation) use one centred column, max 960 px, 32 px padding, page head with the gradient rule.

## 11. Buttons (hero-style, in the Calm palette)

Reference: a dark hero with a pill CTA and a "liquid glass" sign-up button. Adopt its *shape language*
(pills, hairline gradient borders, quiet glass) but keep Calm colours: navy + electric blue, no purple or amber.

**Liquid-glass pill (`.glass-pill`)** — for the one primary call to action on a screen and for toolbar/hero controls.
- Fill: `rgba(255,255,255,.01)` + `backdrop-filter: blur(4px)`; inset top highlight `inset 0 1px 1px rgba(255,255,255,.1)`.
- Border: none; a 1.4 px gradient rim drawn with a masked `::before` — white 45 % at the top and bottom edges,
  fading to 0 in the middle. On Calm tint the rim blue-white: `rgba(112,223,255,.45) → 0 → rgba(112,223,255,.45)`.
- Shape: fully round (`border-radius: 999px`), height 32 px (48 px for a hero CTA), padding 0 16 px (0 29 px hero).
- Text: `--text-1`, Rajdhani 12–13 px, 0.12 em tracking, caps for Latin; Thai labels stay normal case.
- States: hover = rim brightens to 70 % and fill blue 6 %; active = fill blue 12 %; focus = §7 focus ring;
  disabled 38 %. Transition 180 ms `var(--ease)`.

**Which button where**
| Need | Style |
|---|---|
| The one main action (send, start, confirm) | `.btn.primary` blue gradient, or `.glass-pill` at hero size |
| Secondary action | `.btn` outline (§7) |
| Toolbar / icon controls | 40 px glass square, 8 px radius, 1 px `--panel-line-2` |
| Toggles / modes | pill chip (`.cv-pill`), on = cyan text + blue fill |
| Destructive | `.btn.danger` (orange), always behind a confirm |
| Close / dismiss | icon-only ×, visible on hover, 32 px hit area |

One primary action per view. Icon buttons always have an `aria-label`.

## 12. Hero elements borrowed from the reference

| Reference element | Calm adaptation |
|---|---|
| Looping full-bleed video with 0.5 s JS fade in/out | Not used: the WebGL core is the "video". Any future background motion must fade 0.5 s at its loop points and never sit above the core |
| Soft blurred dark blob behind the content | A navy radial (`rgba(2,7,17,.42)`, blur 82 px) behind the wordmark keeps text legible; no hard shapes |
| Navbar: logo left, links centre, CTA right, 1 px gradient divider below | Toolbar left, clock right; the divider becomes a 1 px rule `transparent → blue 20 % → transparent` under page heads |
| Huge headline, one gradient word (`General Sans`, 220 px) | The wordmark: Rajdhani 300 40 px, 0.52 em; the accent is the light, not a gradient: it glows brighter with the voice level (`--vl`) |
| Subtitle, 80 % opacity, `max-w-md` | State label + timer under the wordmark: `--text-2`, 13–15 px, max 28 ch |
| Logo marquee pinned to the bottom, 20 s linear loop | Reserved for passive info only (e.g. the background-task strip). If a marquee is ever added: bottom-centre, glass pill items, 20 s linear loop, paused on hover and under reduced motion |
| Liquid-glass 24 px logo tiles | 24 px glass tile for icons in lists: radius 8 px, same rim as §11 |
| Fonts: Geist + General Sans | Keep Rajdhani + IBM Plex Sans Thai (Thai coverage); do not add new fonts |
| Palette: deep purple-black, indigo/purple/amber gradient | Not used. Calm stays navy + electric blue; the only warm colour is orange for "working" |

## 13. CSS for the glass pill (to add under `html[data-style="calm"]` in `calm.css`)

```css
html[data-style="calm"] .glass-pill {
  position: relative; overflow: hidden; border: 0; border-radius: 999px;
  min-height: 32px; padding: 0 16px; color: var(--text-1);
  font: 500 12px/1 var(--f-holo); letter-spacing: 0.12em;
  background: rgba(255, 255, 255, 0.01); background-blend-mode: luminosity;
  -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px);
  box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.1);
  transition: background 0.18s var(--ease);
}
html[data-style="calm"] .glass-pill::before {
  content: ""; position: absolute; inset: 0; border-radius: inherit; padding: 1.4px; pointer-events: none;
  background: linear-gradient(180deg, rgba(112,223,255,.45) 0%, rgba(112,223,255,.15) 20%, transparent 40%, transparent 60%, rgba(112,223,255,.15) 80%, rgba(112,223,255,.45) 100%);
  -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor; mask-composite: exclude;
}
html[data-style="calm"] .glass-pill:hover { background: rgba(32, 184, 255, 0.06); }
html[data-style="calm"] .glass-pill:active { background: rgba(32, 184, 255, 0.12); }
html[data-style="calm"] .glass-pill.hero { min-height: 48px; padding: 0 29px; }
```
