# Architecture

How Abyss Lantern is put together: what each file owns, the order things run in, and the
numbers that define the feel. Read this before touching a system — most of the game is
coupled through one resource, so a constant changed in the wrong place silently rewrites
the difficulty curve.

Everything below is verified against `js/` at v1.0.0.

---

## 1. Shape of the build

Seven classic scripts, one global namespace, no module system, no bundler, no assets.

```
index.html ──┬── styles.css
             └── js/util.js      math, colour, noise, seeded rng
                 js/audio.js     synthesised WebAudio, zero files
                 js/postfx.js    WebGL2 bloom + water composite
                 js/entities.js  player, plankton, predators, hazards, particles
                 js/world.js     canyon noise, depth zones, spawner, culling
                 js/render2d.js  the emissive scene pass
                 js/game.js      state machine, input, HUD, camera, scoring
```

`js/game.js` boots last and owns the loop; every file above it only attaches to `window.AL`.
Because the scripts are classic, `index.html` runs straight off `file://` as well as HTTP —
that is a hard invariant, checked by [scripts/check.mjs](../scripts/check.mjs), which rejects
ESM, `require`, `fetch`, `XMLHttpRequest`, `new Audio` and `eval` anywhere in `js/`.

The public surface is deliberately small:

| Export | Owner | Purpose |
| --- | --- | --- |
| `AL.boot()` | game.js | entry point, called from the inline script in `index.html` |
| `AL.G` | game.js | live state object (`mode`, `score`, `best`, `postfx`, `viewM`, `quality`) |
| `AL.World`, `AL.DEPTH` | world.js | canyon generator + `FLOOR`/`SURFACE`/`HALF`/`ZONES` |
| `AL.E` | entities.js | every factory and per-entity update |
| `AL.Render` | render2d.js | Canvas 2D scene pass, `canvas()`, `resize(w, h)` |
| `AL.PostFX` | postfx.js | WebGL2 chain, `init(canvas)`, `resize(w, h)`, `render(src, params)` |
| `AL.Audio` | audio.js | `init`, `resume`, `collect`, `flare`, `hurt`, `vent`, `zone`, `win`, `die`, `ui` |
| `AL.clamp/lerp/rng/fbm1/…` | util.js | the shared maths the other files are written in |

---

## 2. One frame

```
requestAnimationFrame → tick(dt)
  dt = min(dt, 0.05)                     // a stall never teleports the sim
  ├─ mode 'title' → titleStep(dt)        // attract mode: camera drifts up, no diver
  ├─ mode 'play'  → step(dt)
  │     readInput()                      // keys + pointer + fingers → inp
  │     AL.E.updPlayer(p, dt, inp, world, fx)   // movement, lamp burn, vents, bites
  │     camera approach (y leads the player by 0.14 viewH, x lags toward the canyon centre)
  │     AL.World.step(dt, p, view)       // generate → ensure → update entities → cull
  │     handleEvents()                   // collect sfx, combo pop, damage flashes
  │     HUD sync + Audio.vent()
  ├─ mode 'dead' | 'win' → endStep(dt)   // the scene keeps living behind the card
  └─ draw()
        AL.Render draws metres into an offscreen 2D canvas (the "scene")
        if (G.postfx) AL.PostFX.render(AL.Render.canvas(), params)   // → visible canvas
        else          scene is blitted flat through glFallback
```

`params` is a plain object built at the end of `step()` — time, bloom threshold, lamp
screen position and radius, `zone`, `danger`, `heat`, `flare`, `exposure`, `god`, `caustic`,
`quality`, `speed`. Keeping it a struct rather than reading game state inside the shader
setup is what lets the tests render a synthetic frame.

---

## 3. The render pipeline

`postfx.js` is the only WebGL in the project. `render2d.js` never touches GL.

```
scene (Canvas 2D, emissive only)
  └─ texture upload (RGBA8 / UNSIGNED_BYTE — the only format a 2D canvas can give you)
      ├─ bright pass   threshold = 0.5 − flare·0.03 (game.js:453)
      ├─ bloom level 1 ½-res, separable Gaussian at 1.0 / 2.4 px taps (+5.0 when quality > 0.7)
      ├─ bloom level 2 ¼-res, 1.4 px taps (+3.4 / 7.0 when quality > 0.7), threshold × 0.72
      └─ composite     ← the whole look lives in this fragment shader
```

Both pyramid levels are float textures when `EXT_color_buffer_float` exists (`postfx.js:190`,
feeding `hl = hdr ? 1 : 0` at `:280`) and RGBA8 when it does not — the bloom just clips a
little harder on old mobile GPUs. The *scene* texture is always RGBA8, because a 2D canvas
cannot be uploaded as anything else. The wide taps are gated on `quality > 0.7`, which is how
the adaptive guard buys back frame time without rebuilding the chain.

Composite stages, in shader order:

1. **Refraction** — the scene is sampled through a two-octave sine displacement that grows
   with `heat` and speed, so the water bends rather than sitting flat.
2. **Lamp mask** — a radial falloff around `lampX/lampY/lampR` multiplies the scene. This is
   the "light is vision" rule at the pixel level: at 3 % fuel you can see about a body-length.
3. **God-rays** — radial streaks from above, weighted by `god` (0 in the midnight zone, 1 in
   the shallows) and by the sun angle, so they only exist where sunlight could.
4. **Caustics** — animated interference bands, `caustic`-weighted, again top-of-column only.
5. **Depth grade** — water colour per zone plus a blue-green→black ramp; fog darkens the
   unseen parts of the canyon.
6. **Chromatic aberration** — R and B sampled on opposite radial offsets, the split growing
   with screen radius and with `danger` and `speed`, so pain literally warps the frame.
7. **Heat tint + danger pulse** — amber scaled by `ventHeat` while you are in a plume, and a
   red edge pulse driven by `danger = max(hurtFx, low-fuel, stun)` (`game.js:445`). The screen
   goes hostile before any number does, which is the only health bar the game has.
8. **ACES tonemap → grain → vignette.**

Bloom uses two levels instead of one wide blur because a single large kernel washes out the
plankton chains that the score depends on reading at a glance.

**Fallback.** If `getContext('webgl2')` fails, `G.postfx` is `false`, the scene canvas is
blitted through a 2D context and a console warning says so. The game is playable, not pretty.

**Adaptive quality.** `G.frameAvg` above 27 ms for 50 frames drops `G.quality` to `0.4` and
re-sizes the GL buffers; under 13 ms for 200 frames it climbs back. This is why the smoke
test asserts on *state*, never on frames-per-second.

---

## 4. Coordinates, camera and the portrait fix

The world is in **metres**, y grows downward, `FLOOR = 2400` is where you wake and
`SURFACE = 0` is the win line. `ppm = H / VIEW_M` converts to device pixels.

```js
VIEW_M = clamp(max(VIEW_MIN, SIDE_M * ch / cw), VIEW_MIN, VIEW_MAX)   // 30 / 52 / 27
```

Desktop aspect gives 30 m of column. A 390×844 phone would show ~14 m at that constant —
less than one canyon width, so the walls leave the frame and the game reads as an empty
tunnel. `SIDE_M` asks for at least 27 m sideways; the ceiling keeps a tablet from
zooming out so far that the hunters become dots. Portrait therefore renders a 52 m column
with ~24 m of canyon visible at once. Because the column is taller, plankton density is
scaled by `clamp((bottom - top) / 30, 1, 1.8)` in `World.ensure` so the harvest rate per m²
matches desktop rather than becoming free fuel.

---

## 5. Procedural content

No level data exists. The canyon is a pure function of depth, so a screenshot is
reproducible from `(seed, y)`.

```js
centerAt(y) = 30 + sin(y·0.0105)·10.5 + fbm1(y·0.0040 + 3.1, 3)·8.5
halfAt(y)   = (13.8 + sin(y·0.0181 + 1.1)·3.6 + fbm1(y·0.0075 + 9.4, 3)·4.4) · nar
detailAt(y, side) = fbm1(y·0.085 + side·137.3, 4)·1.6 + fbm1(y·0.32 + side·51.7, 2)·0.45
```

`fbm1` is layered value noise over `AL.rng`, an integer hash — no `Math.random()` in the
terrain, so `detailAt` is stable across frames while `nar` (a slow pinch) keeps occasional
chokepoints. `leftAt`/`rightAt` are the collision walls; render uses `detailAt` for the rock
silhouette only, which is why you can graze a wall that looks wider than it is.

**Zones** (`AL.DEPTH.ZONES`) are the only authored content — four rows of colour, light and
pressure, indexed by depth:

| Zone | metres | water | `god` | `caustic` | `moteMul` | `danger` | hunters |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Midnight | 2400 → 1600 | `[3,10,20]` | 0.0 | 0.0 | 0.9 | 1.00 | ghoul, ghoul, viper |
| Twilight | 1600 → 700 | `[7,28,46]` | 0.12 | 0.06 | 1.2 | 1.15 | viper, ghoul, sifter |
| Sunlight | 700 → 110 | `[16,72,102]` | 0.6 | 0.4 | 1.45 | 1.30 | sifter, viper |
| Shallows | 110 → −6 | `[44,136,162]` | 1.0 | 0.85 | 1.1 | 1.45 | sifter |

The danger column is the reason the last 100 m are the hardest part of a good run.

**Generation and lifetime.** `World.generate(top)` advances `genY` upward in 4–11 m steps,
seeding motes, jellies, urchins, kelp, vents and schools from the zone table; `cull()` drops
anything outside the view band plus its margin. Arrays stay bounded by construction, so a
30-minute run costs the same as a 30-second one.

**Spawning is density-gated, not scheduled.** `ensure()` compares live counts to a target:

```
want       = 52 · moteMul · (fuel<30 ? 0.85 : 1) · clamp(viewH/30, 1, 1.8)
difficulty = clamp(0.6 + progress·1.2 + t/240, 0.6, 2.3)
hunger     = 0.5 + heat·0.8 + (1 − fuel/fuelMax)·0.9
cap        = clamp(2 + round(difficulty·3·danger), 2, 9)
predAcc   += 0.016 · hunger · difficulty · danger
```

`hunger` is the mean-spirited part: a dim lamp and a hot body both raise the spawn rate, so
panicking (flaring) and hiding (draining to the edge of dark) both cost you.

---

## 6. One resource, three jobs

`fuel` is health, visibility and bait at once. That is the whole design; the numbers below are
the tuning surface, all in `entities.js`.

| Effect | Formula |
| --- | --- |
| Passive burn | `2.55 + 11.5 · flare` per second, `−0.75` in the sunlight zone |
| Lamp radius | `(5.2 + 11.5 · fuel01^0.72) · (1 + 0.62 · flare)` |
| Plankton harvest | `val · (1 + combo · 0.05)`, rich motes worth more |
| Vent lift + feed | `+9.5/s` fuel, `vy −= 26·dt·power`, `ventHeat += 1.15·dt` |
| Overheat | past `ventHeat 1.7`, burn `12/s` instead |
| Wall scrape | `−1.5` fuel plus a 0.25 s hurt flash |
| Bite | ghoul 21, viper 17, sifter 27 — plus knockback, a hurt flash and a broken chain |
| Death | `fuel <= 0` → `finish(false)`, no separate health bar |

`flare` ramps toward 1 at rate 16 and back to 0 at 4.2 — the slow decay is deliberate, it
makes releasing the flare feel like the beam "settling".

---

## 7. Predator model

`E.updPredator` is a five-state machine; nothing else in the game moves like this.

```
                 flare > 0.55 && d < lampR·1.15  (fx 'burn')
  stalk ─────────────────────────────────────────────────────────┐
    │                                                            ▼
    │ d < lungeRange && cd ≤ 0 && p.alive                      flee  ── timer ──▶ stalk
    ▼                                                            ▲
  lunge ── timer ──▶ stalk  (cd = rand 0.9–1.9)                   │
                   │                                              │
                   └──────── contact: d < pr.r + p.r ─────────────┘
                                (fx 'bite', timer 1.1–1.9, alarm = 1)
```

`flee` retreats straight away at 1.5× speed, which is what makes a flare feel like a weapon
even though it never deals damage. `stalk` is not a beeline: it adds a lateral sweep
(`sin(ph·0.55 + spine.length)`) so hunters circle, and a `bold` multiplier of up to 1.75 as
your fuel drops below 34 % — a dim lamp is read as a wounded animal. The `stun` branch in
`updPredator` is currently unreachable; nothing assigns it. If you want a defensive beat
(a ram, a vent blast) that is the slot, and it should set `pr.timer` on the way in.

| Kind | r | speed | lunge | range | sight | dmg | segments | shape |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ghoul | 1.5 | 6.2 | 21 | 8.5 | 30 | 21 | 15 | heavy head, short tail — the ambusher |
| viper | 1.15 | 7.6 | 26 | 11 | 34 | 17 | 20 | long, adds a lateral sine weave |
| sifter | 2.6 | 4.1 | 13 | 6 | 26 | 27 | 13 | wide slow filter-feeder, hits hardest |

Bodies are a `spine` array of `(x, y)` pairs dragged behind the head, which is why they read
as animals rather than as circles: `render2d.js:612` paints the spine as a tapered ribbon and
puts the creature's own lure light on the tip. `alarm` — set when a hunter commits to a lunge
or breaks into flight, decaying at `2.2/s` — is what turns its eyes red and widens its glow.
It is a read, not a network: other hunters do not react to it, so the tell is for the player
alone, and learning to see it mid-dark is the actual skill the game is testing.

Contact resolution lives at the end of the update: `d < pr.r + p.r && p.alive && state !== 'flee'`
applies damage, pushes the attacker into `flee`, and sets `ev.bite` for the HUD and audio.

Other fauna, each with its own cost — `handleEvents` in `game.js` is the single place those
costs are paid:

- `updMote` — plankton drifts, then magnetises into a flare (`pull = (1 − d/reach)·(1.1 + 15·flare)`);
  `val` is 5.5, or 17 for a rich bloom.
- `updJelly` — a bell that pulses upward and shoves you sideways. No fuel damage, but a
  contact resets the combo and jolts the camera, which is what actually costs you a run.
- `updUrchin` — a static spine field on the rock. `stun 0.28` plus a hard knockback; it never
  drains the lamp, it just throws you off a line you were holding.
- `updSchool` — boids-lite shoal that `spook`s at `flare > 0.35`; scattering them is a tell
  that something bigger is moving behind them.
- `makeVent`, `makeKelp`, `makeCurrent` — `currentAt(y)` sums the overlapping current bands and
  clamps to ±2.4, and `entities.js:55` applies it as `vx += cur · 8 · dt`, so up to ~19 m/s² of
  sideways push. It works at all times, which is why a canyon corner can kill you without a
  single hunter on screen.

---

## 8. Input

`readInput()` merges three devices into one structure (`inp.x/y`, `aimX/aimY`, `down`,
`fingers`, `keys`, `mouse`), so gameplay code never asks which device produced the frame.

| Intent | Keyboard / mouse | Touch |
| --- | --- | --- |
| swim | `W A S D` / arrows | drag one finger — steer toward it |
| aim beam | mouse position | the same finger |
| flare | `Space` or left button | hold **two** fingers |
| pause | `Esc` / `P` | the on-screen PAUSE button |
| mute | `M` | the speaker button |

The `> 26·dpr` guard in the one-finger branch is a dead zone so a tap-while-swimming does not
snap the beam. `blur` clears keys, mouse and fingers — otherwise a backgrounded tab resumes
with a phantom flare.

---

## 9. Audio

`audio.js` builds every sound from oscillators and a noise burst through a shared master
gain: `blip()` for UI and collect pitch, `burst()` for flare and burn, plus a low `beat()`
that tracks danger. There are no audio files, so nothing is loaded, decoded or cached —
`A.init()` runs on the first gesture because browsers refuse an autoplaying context, and
`A.resume()` re-arms it after a tab suspension.

---

## 10. HUD and layout

`index.html` holds one `<canvas id="screen">` plus DOM overlays (`#lamp`, `#depth-rail`,
`#ticker`, `#combo`, `#mute`, `#pausebtn`, and the `title` / `pause` / `over` screens). Game
state never reaches the canvas for UI: `game.js` toggles classes (`.hidden`, `.show`, `.low`,
`.hot`, `.pop`, `.off`, `.win`, `.record`) and `styles.css` owns every appearance.

Mobile rules, because this is where regressions hide:

- `touch-action: none` on body and canvas, `pan-y` on overlay screens — the canvas cannot
  scroll or zoom the page, but a tall title card is still reachable.
- Overlay screens are `overflow-y: auto` with a centred `.frame` using `margin: auto`, which
  centres when there is room and scrolls when there is not.
- HUD offsets are `calc(... + env(safe-area-inset-*, 0px))` so the lamp and the pause button
  clear a notch.
- `@media (hover: none) and (pointer: coarse)` swaps the keyboard chart for the touch chart
  and reveals `#pausebtn`. `scripts/check.mjs` asserts those classes exist; `tests/smoke.mjs`
  asserts the computed styles in a real mobile emulation context, and does a bounding-box
  overlap scan across the five HUD elements.

---

## 11. Scoring

```
score = climbed·10 + motes·25 + bestCombo·40 + (win ? max(0, 420 − elapsed)·26 : 0)
```

Depth is the headline number and the one stored as the record, so the leaderboard line stays
comparable across devices with different frame rates. The speed bonus is only for a surface,
which makes the 420 s budget a soft win condition rather than a hard timer.
`abyss-lantern.best.v1` in `localStorage` is the only persistence in the project, and it is
wrapped in `try` because private-mode storage throws.

---

## 12. How to change things safely

| You want to… | Touch | Verify with |
| --- | --- | --- |
| rebalance the lamp | `drain`, `lampR`, harvest values in `entities.js` | `npm test` (the death/win paths depend on them) |
| add a hunter | a row in `PRED`, a `kinds` entry in `ZONES`, a spine shape in `render2d.js` | `npm test`, then a real run — spawn cap and `danger` gate it |
| add a hazard | `entities.js` factory + update, `world.js` spawn + cull, `render2d.js` paint | `npm test`, `npm run check` |
| change the look | `FS_COMP` in `postfx.js` only | readback check in `smoke.mjs` (`avg`, `blown`, `err`) |
| change layout | `styles.css` | the phone block in `smoke.mjs` (overlap scan, gesture lock, reachability) |

The invariants CI enforces: no network of any kind, no dependencies at runtime, no build
step, no ES modules in `js/`, no committed credentials, and `index.html` referencing only
files that exist. Keep them and the project stays a folder you can email someone.
