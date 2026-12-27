# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-27

First public build. The whole game ships in one commit; the entries below describe the
capability set rather than an incremental history.

### Added

- **Core loop** — climb 2 400 m of procedurally generated canyon to the surface with a
  single shared resource: lamp fuel is health, draw distance, oxygen clock and lure.
- **Procedural world** — hash-noise canyon shape (`centerAt`, `halfAt`, `detailAt`), four
  depth zones with their own palette, density and danger, drifting currents, marine snow,
  vent plumes, kelp, plankton blooms, jelly bells and urchin spine fields.
- **Three hunter species** with a shared spine-follow kinematic model and a
  stalk / lunge / flee state machine: pack ghoul, viper eel, heavy sifter.
- **Rendering** — Canvas 2D emissive scene pass uploaded to a WebGL2 texture, then bright
  pass, two-level separable Gaussian bloom, and a composite doing refraction, the
  lamp-darkness mask, god-rays, surface caustics, depth grade, water fog, heat tint, the
  low-lamp red pulse, chromatic aberration, ACES tonemap, grain and vignette.
- **Audio** — entirely procedural WebAudio: ambience, vent hiss, bite and bump impacts,
  flare whoosh, pickup chimes and a depth-linked drone. No audio files.
- **Scoring** — metres climbed, plankton taken, best chain and a surface-time bonus, with
  the deepest climb persisted in `localStorage` under `abyss-lantern.best.v1`.
- **Mobile pass** — aspect-driven view column so portrait phones see ~24 m sideways,
  plankton fill scaled to the visible height, `touch-action:none` gesture lock,
  `env(safe-area-inset-*)` HUD insets, a non-overlapping wrapped ticker, 44 px touch
  targets, a touch-only control chart and an on-screen `PAUSE` button.
- **Adaptive quality** — DPR and bloom taps drop when the frame average stays above 27 ms
  and recover below 13 ms.
- **Tooling** — `scripts/check.mjs` static gate, `tests/smoke.mjs` headless pixel-readback
  test (23 checks), `tests/shots.mjs` screenshot regeneration, GitHub Actions CI, GitHub
  Pages deployment, `start.bat` and `start-phone.bat`.

### Known limits

- Audio only starts after the first click, tap or key press (browser autoplay policy).
- Without WebGL2 the game runs the flat Canvas 2D path and skips the post chain.
- Reduced-resolution fallback on weak GPUs is tuned for desktop; phones rely on the
  adaptive guard.

[Unreleased]: https://github.com/ramparolkar29/abyss-lantern/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/ramparolkar29/abyss-lantern/releases/tag/v1.0.0
