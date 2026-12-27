<p align="center">
  <img src="docs/assets/hunters.jpg" alt="Abyss Lantern: the lamp lights a shoal of plankton, jelly bells, urchin fields and three hunter silhouettes in the midnight zone" width="100%">
</p>

<h1 align="center">ABYSS LANTERN</h1>

<p align="center">
  <b>The last spark of light in a drowning world.</b><br>
  Swim up 2 400 m of procedurally generated abyss. Your lamp is your health, your<br>
  vision and your bait — light harvests plankton, and light is also what the dark hunts.
</p>

<p align="center">
  <a href="https://ramparolkar29.github.io/abyss-lantern/"><img alt="Play live" src="https://img.shields.io/badge/%E2%96%B6_PLAY_LIVE-github_pages-ffc06a?style=for-the-badge&labelColor=0d1b26"></a>
</p>

<p align="center">
  <a href="https://github.com/ramparolkar29/abyss-lantern/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/ramparolkar29/abyss-lantern/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/ramparolkar29/abyss-lantern/releases/tag/v1.0.0"><img alt="release" src="https://img.shields.io/badge/release-v1.0.0-4fd8ff"></a>
  <img alt="license" src="https://img.shields.io/badge/license-MIT-4fd8ff">
  <img alt="runtime dependencies" src="https://img.shields.io/badge/runtime_deps-0-2ea44f">
  <img alt="build step" src="https://img.shields.io/badge/build_step-none-2ea44f">
  <img alt="WebGL2" src="https://img.shields.io/badge/WebGL-2.0-2f6f9f">
  <img alt="code size" src="https://img.shields.io/github/languages/code-size/ramparolkar29/abyss-lantern">
</p>

---

## Contents

- [Play it](#play-it)
- [The one mechanic](#the-one-mechanic)
- [Controls](#controls)
- [What actually kills you](#what-actually-kills-you)
- [Zones](#zones)
- [How it renders](#how-it-renders)
- [Run it locally](#run-it-locally)
- [On a phone](#on-a-phone)
- [Development](#development)
- [Tuning knobs](#tuning-knobs)
- [Browser support](#browser-support)
- [Known limits](#known-limits)
- [Repository layout](#repository-layout)
- [Contributing](#contributing)
- [License](#license)

## Play it

| | |
|---|---|
| **Online** | <https://ramparolkar29.github.io/abyss-lantern/> — no install, works on a phone |
| **Offline** | double-click `index.html`, or double-click `start.bat` |

Everything is generated at runtime: no textures, no meshes, no audio files, no bundler.

## The one mechanic

One number does four jobs. **Lamp fuel** is your hit points, your draw distance, your
oxygen clock and your lure — spending it to see is exactly what makes you findable.

- Harvest the green plankton bloom to refill. Chained pickups compound the yield.
- Ride a vent plume for a hard recharge — linger and the rock cooks you instead.
- **Flare** to scatter hunters and vacuum the bloom, at a brutal fuel cost.
- Reach 0 m — the surface — before the lamp goes out. A run is roughly three minutes.

There are no levels and no lives. Depth, score and the hunters' interest all come from
the same two numbers: how much fuel is left, and how bright you have been burning.

## Controls

| Input | Action |
|---|---|
| `W` `A` `S` `D` / arrows | swim |
| mouse | aim the beam |
| hold left click / `SPACE` | flare |
| `P` / `ESC` | pause |
| `R` | restart after a run |
| `M` | mute |

Touch: **one finger** steers and aims toward itself, **two fingers** flare, and a
`PAUSE` button appears in the top-right on coarse-pointer devices.

## What actually kills you

Nothing shoots at you. The pressure comes from six systems reading the same fuel gauge:

| Threat | Mechanic | Tuned in |
|---|---|---|
| **The clock** | `2.55/s` idle drain, `14/s` at full flare | [`js/entities.js`](js/entities.js) `updPlayer` |
| **Hunters** | ghoul (21 dmg, packs), viper (fast eel, 17), sifter (heavy disc, 27). Stalk → circle → lunge, and they flee a flare | [`js/entities.js`](js/entities.js) `PRED` |
| **Your own light** | `hunger = 0.5 + heat·0.8 + (1 − fuel/fuelMax)·0.9` — flaring *and* a dying lamp both raise it | [`js/world.js`](js/world.js) `ensure` |
| **Spawn pressure** | `difficulty = clamp(0.6 + progress·1.2 + t/240, 0.6, 2.3)`, up to `clamp(2 + round(difficulty·3·zoneDanger), 2, 9)` hunters | [`js/world.js`](js/world.js) `ensure` |
| **Terrain** | the canyon meanders and narrows to ~12 m; wall hits cost fuel; lateral currents reach 19 m/s² | [`js/world.js`](js/world.js) `halfAt` |
| **Vents** | `+9.5` fuel/s and lift, past `ventHeat 1.7` it burns `12` fuel/s instead | [`js/entities.js`](js/entities.js) `updPlayer` |
| **Static hazards** | jelly bells break your chain and jolt the camera, urchin fields stun and throw you, and a bite scatters the plankton you were about to eat | [`js/entities.js`](js/entities.js) |

Zone danger rises from 1.0 at the floor to 1.45 near the surface, so the climb gets
busier the closer you get to winning — the last 110 m are the most crowded part of a run.

## Zones

<p align="center">
  <img src="docs/assets/gameplay-flare.jpg" alt="Flaring at 2 333 m in the Midnight zone: the beam blows out the canyon wall and a hunter is caught inside the light" width="100%">
</p>

Four zones run floor to surface, each with its own water colour, creature density,
god-ray strength and caustic level: **Midnight** (2400–1600 m) → **Twilight**
(1600–700 m) → **Sunlight** (700–110 m) → **The Shallows** (110 m to the surface).

## How it renders

A Canvas 2D pass draws only *emissive* content — bright pixels are light sources,
everything else is silhouette. That canvas is uploaded into a WebGL2 texture each frame
and pushed through a multi-pass chain:

```
canvas 2D emissive pass  →  bright pass  →  bloom (½ and ¼ separable Gaussian)  →  composite
                                                                            ├─ water refraction
                                                                            ├─ lamp-darkness mask
                                                                            ├─ god-rays, surface caustics
                                                                            ├─ depth grade + water fog
                                                                            ├─ heat tint, low-lamp red pulse
                                                                            └─ ACES tonemap, grain, vignette
```

`EXT_color_buffer_float` is optional — the bloom pyramid degrades to RGBA8 without it.
The scene target is always RGBA8 because a canvas source cannot be uploaded as float.
Full module map, the predator model and the noise functions: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Run it locally

```bash
python -m http.server 8080 --bind 127.0.0.1     # then open http://127.0.0.1:8080
```

Or just open `index.html` — the scripts are classic (non-module) files sharing one `AL`
namespace, so the game runs from `file://` too. Prefer `127.0.0.1` over `localhost`: if
`localhost` resolves to the IPv6 `::1` first, an IPv4-only server looks like a dead port.

## On a phone

<p align="center">
  <img src="docs/assets/mobile-portrait.jpg" alt="Portrait play on a 390 by 844 phone viewport" width="300"> &nbsp;
  <img src="docs/assets/mobile-landscape.jpg" alt="Landscape play showing the canyon walls and a jelly bell" width="420">
</p>

- The view column is aspect-driven (`VIEW_MIN` / `VIEW_MAX` / `SIDE_M` in `js/game.js`),
  so portrait shows a tall slice of water with ~24 m sideways instead of ~14 m.
- Plankton fill scales with the visible height, so the fuel economy matches desktop.
- `touch-action:none` on the canvas: a finger drag steers, it never pans or pinch-zooms.
- The HUD respects `env(safe-area-inset-*)`, the ticker drops below the sound button
  instead of overlapping it, and the control chart swaps to touch rows on coarse pointers.
- `start-phone.bat` serves the folder over Wi-Fi (`0.0.0.0`) and prints your PC's IPv4
  address, if you would rather play off a local machine.

## Development

```bash
npm install            # dev-only: playwright, for the headless smoke test
npm run check          # static gate: syntax, asset references, secret scan
npm test               # boots the game in headless Chromium and reads back pixels
npm run shots          # regenerate the screenshots in docs/assets from this build
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the same two gates on
every push and pull request. The **game itself has zero runtime dependencies** — the only
`devDependency` is the browser driver used by the test, and it is never imported by the
game code.

`npm test` renders with SwiftShader, so it asserts structure rather than frame rate:
WebGL2 context acquired, post chain enabled, mode transitions
(`title → play → dead → play → win`), non-black pixel statistics with a bounded
clipping ratio, `glGetError() === 0`, and zero uncaught page errors.

Every screenshot in this README came from `npm run shots`, which drives the same code paths
a player uses — it holds the real flare key and seeds hunters through `AL.E.makePredator`, so
a shot can never show a scene the game cannot produce. Pass a directory to write elsewhere
while experimenting: `npm run shots -- ../scratch/shots`.

## Tuning knobs

| Where | Knob | Effect |
|---|---|---|
| `js/game.js` | `VIEW_MIN` 30 / `VIEW_MAX` 52 / `SIDE_M` 27 | metres of water on screen — zoom |
| `js/world.js` | `AL.DEPTH.FLOOR` 2400 | run length |
| `js/entities.js` | drain and recharge rates | fuel pressure |
| `js/entities.js` | `PRED` table | hunter speed, damage, segment count |
| `js/game.js` | `exposure`, `threshold` in the `PostFX.render` call | overall brightness / bloom |
| `js/postfx.js` | `ambient`, `fog`, `bAmt` | how black the abyss stays |
| `js/postfx.js` | `lr` in the lamp mask | radius of visible light |
| `js/game.js` | `tick()` quality guard | adaptive resolution thresholds |

## Browser support

| Browser | Status |
|---|---|
| Chrome / Edge 90+, Firefox 115+ | full post chain |
| Safari 15+ | full post chain (`EXT_color_buffer_float` optional) |
| No WebGL2 | plays on the flat Canvas 2D path, post chain skipped |
| Mobile Chrome / Safari | portrait and landscape, touch controls |

## Known limits

- Audio starts on the first click, tap or key press — browsers block autoplay.
- The adaptive guard drops DPR and bloom taps if the frame average stays above 27 ms,
  and recovers below 13 ms. On a mid-range phone expect it to run at reduced resolution.
- A bite scatters plankton that is already on screen; this is intentional, but it can
  feel unfair at low fuel in the Shallows.
- The canyon is 2D with a fake parallax band — there is no depth buffer, so the walls
  never occlude the diver.

## Repository layout

```
index.html        entry point, HUD and screens markup
styles.css        visual identity, HUD, title / pause / game-over screens
js/util.js        math, noise, palette, the additive glow helper
js/audio.js       procedural WebAudio only — no sound files
js/postfx.js      WebGL2 pipeline: bright pass, two-level bloom, composite
js/entities.js    player, plankton, jellies, schools, urchins, predators, particles
js/world.js       procedural canyon, zones, spawner, currents, marine snow
js/render2d.js    the emissive scene pass into an offscreen canvas
js/game.js        boot, input, state machine, HUD, main loop
scripts/check.mjs static gate used by CI (syntax, asset refs, secret scan)
tests/smoke.mjs   headless browser test with a pixel readback
tests/shots.mjs   regenerates docs/assets from the shipped code paths
docs/             architecture notes and screenshots
```

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) — short version: branch off `main`, keep the
runtime dependency-free, run `npm run check && npm test` before opening a PR, and keep
one PR to one change. Security reports go in [SECURITY.md](SECURITY.md).

## License

Released under the [MIT License](LICENSE). Gameplay recordings and screenshots made from
this build are fine to share with a link back.

<details>
<summary><b>Also in this repo</b></summary>

- [CHANGELOG.md](CHANGELOG.md) — release history
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — modules, render pipeline, procedural systems
- [CONTRIBUTING.md](CONTRIBUTING.md) — setup, code style, PR checklist
- [SECURITY.md](SECURITY.md) — how to report a problem
- [.github/CODE_OF_CONDUCT.md](.github/CODE_OF_CONDUCT.md) — community guidelines
- [v1.0.0 release](https://github.com/ramparolkar29/abyss-lantern/releases/tag/v1.0.0)

</details>
