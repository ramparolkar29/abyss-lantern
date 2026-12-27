# ABYSS LANTERN

**Play it live:** <https://ramparolkar29.github.io/abyss-lantern/>

A dependency-free HTML5 abyss-climber. You are the last spark of light in a drowning
world: swim up 2400 m of procedurally generated canyon. Your lamp is your health,
your vision and your bait — light harvests plankton, and light also calls hunters.

## Run it

**Easiest** — double-click `index.html`, or drag it into Chrome / Edge.
Everything is procedural (no textures, no audio files, no build step), so it works
straight off the filesystem.

**Or double-click `start.bat`** — it starts a local server on port 8080 and opens the
game for you. Keep that window open while you play; close it to stop the server.

**On a phone** — double-click `start-phone.bat` instead. It binds `0.0.0.0`, prints
your PC's IPv4 address, and you open `http://that-address:8080` from a phone on the
same Wi-Fi. Windows will ask once to let Python through the firewall.

**Served by hand:**

```bash
cd abyss-lantern
python -m http.server 8080 --bind 127.0.0.1
# or: npx --yes http-server -p 8080
```

then open <http://127.0.0.1:8080>. Prefer `127.0.0.1` over `localhost` — if
`localhost` resolves to the IPv6 `::1` first, an IPv4-only server looks like a dead
port. If the browser says "connection refused", the server process is not running.

Requires a WebGL2 browser (Chrome, Edge, Firefox, Safari 15+). Without WebGL2 the
game still plays — it drops to the flat canvas path and skips the post chain.

## Controls

| Input | Action |
|---|---|
| `W` `A` `S` `D` / arrows | swim |
| mouse | aim the beam |
| hold left click / `SPACE` | flare — scatters hunters, vacuums bloom, brutal fuel cost |
| `P` / `ESC` | pause |
| `R` | restart after a run |
| `M` | mute |

Touch works too: one finger steers toward itself, two fingers flare, and a PAUSE
button appears in the top-right corner on touch devices.

## On a phone

It runs in portrait and landscape — the whole pipeline is WebGL2 with no assets to
load. The view column is aspect-driven (`VIEW_MIN`/`VIEW_MAX`/`SIDE_M` in
`js/game.js`), so a portrait phone sees a tall, wide-enough slice of the canyon
(~24 m across instead of ~14 m) and the plankton fill scales with it, so the fuel
economy stays the same as on a monitor. The title screen scrolls when it does not
fit, the control chart swaps to the touch rows on coarse pointers, the ticker drops
below the sound button instead of sitting on it, and the HUD corners respect
`env(safe-area-inset-*)`. `touch-action:none` on the canvas keeps a finger drag
from panning or pinch-zooming the page.

Expect it to feel best on a recent phone: the post chain is the cost, and the
adaptive guard in `tick()` drops resolution and bloom taps when frames get slow.

## The loop

Fuel drains constantly and faster while flaring (`2.55 + 11.5 * flare` per second).
Plankton refills it and chains into a combo multiplier. Vent plumes recharge hard —
linger in one and the rock cooks you (`ventHeat > 1.7` starts burning fuel instead).
Being bitten costs fuel and breaks the chain. Score is metres climbed, plankton
taken, best chain, and a bonus for surfacing fast. Deepest climb is stored in
`localStorage` under `abyss-lantern.best.v1`.

Four zones run floor to surface: Midnight Zone (2400–1600 m), Twilight Zone
(1600–700 m), Sunlight Zone (700–110 m) and the Shallows (110 m to the surface).
Each changes water colour, creature density, god-ray strength and caustics.

## What actually kills you

Nothing shoots at you and there are no levels. The pressure comes from six systems
that all read the same two numbers — how much fuel is left, and how bright you
have been burning:

| Threat | Mechanic | Where it is tuned |
|---|---|---|
| **The clock** | fuel drains `2.55/s` idle, `14/s` at full flare. A run is ~3 minutes of light | `js/entities.js` `updPlayer` |
| **Hunters** | ghoul (slow, 21 dmg), viper (fast eel, 17), sifter (heavy, 27). They stalk, circle, lunge, and flee a flare | `js/entities.js` `PRED` |
| **Your own light** | `hunger = 0.5 + heat*0.8 + (1 − fuel)*0.9`. Flare and a dying lamp both raise it, so the more you need light the more they want you | `js/world.js` `step` |
| **Spawn pressure** | `difficulty = 0.6 + progress*1.2 + t/240` (max 2.3), hunters on screen up to `2 + difficulty*3*zoneDanger` (max 9) | `js/world.js` `step` |
| **Terrain** | the canyon meanders and narrows to ~12 m; wall hits cost 1.5 fuel each; lateral currents push up to 19 m/s² | `js/world.js` `halfAt`, `currentAt` |
| **Vents** | a plume refills 9.5 fuel/s and lifts you, but past `ventHeat 1.7` it burns 12 fuel/s | `js/entities.js` `updPlayer` |
| **Static hazards** | jelly bells stun and break the chain, urchin spine fields stun and throw you, and a bite scatters the plankton you were about to eat | `js/entities.js` |

The zone danger table (1.0 → 1.45 from floor to surface) means the climb gets
busier as you get closer to winning, and the last 110 m are the most crowded
part of the run.

## Files

```
index.html      entry point, HUD and screens markup
styles.css      visual identity, HUD, title / pause / game-over screens
start.bat       launches a local server on 8080 and opens the game
start-phone.bat same server bound to the Wi-Fi, so a phone can reach it
js/util.js      math, noise, palette, the additive glow helper
js/audio.js     procedural WebAudio only — no sound files
js/postfx.js    WebGL2 pipeline: bright pass, two-level bloom, composite
js/entities.js  player, plankton, jellies, schools, urchins, predators, particles
js/world.js     procedural canyon, zones, spawner, currents, marine snow
js/render2d.js  the emissive scene pass into an offscreen canvas
js/game.js      boot, input, state machine, HUD, main loop
```

Scripts are classic (non-module) and share one `AL` namespace, which is what lets
the game run from `file://`.

## Rendering

The 2D canvas draws only *emissive* content — bright pixels are light sources,
everything else is silhouette. Each frame that canvas is uploaded into a texture
and pushed through: bright pass → separable Gaussian bloom at half and quarter
resolution → a composite that does water refraction, the lamp-darkness mask,
chromatic aberration, god-rays, surface caustics, depth colour grade, water fog,
heat tint, the low-lamp red pulse, ACES tonemap, grain and vignette.

`EXT_color_buffer_float` is optional; the bloom pyramid degrades to RGBA8 when it
is missing. The scene target is always RGBA8 because a canvas source cannot be
uploaded as float.

## Tuning knobs

| Where | Knob | Effect |
|---|---|---|
| `js/game.js` | `VIEW_MIN` (30) / `VIEW_MAX` (52) / `SIDE_M` (27) | metres of water on screen — zoom |
| `js/world.js` | `AL.DEPTH.FLOOR` (2400) | run length |
| `js/entities.js` | drain and recharge rates | fuel pressure |
| `js/game.js` | `exposure`, `threshold` in the `PostFX.render` call | overall brightness / bloom |
| `js/postfx.js` | `ambient`, `fog`, `bAmt` | how black the abyss stays |
| `js/postfx.js` | `lr` in the lamp mask | radius of visible light |
| `js/game.js` | `tick()` quality guard | adaptive resolution thresholds |

## Known limits

Audio starts on the first click or key press — browsers block autoplay. The
adaptive quality step drops DPR and bloom taps if the frame average stays above
27 ms, and recovers below 13 ms.
