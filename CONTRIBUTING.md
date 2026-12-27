# Contributing

Thanks for taking an interest. This is a small, deliberately dependency-free game, so the
bar for a change is "keeps it playable from a single folder".

## Ground rules

1. **The game stays dependency-free.** Nothing in `js/` may `import`, `require` or fetch a
   third-party library, asset or font. Dev-only tooling (the headless test) is the single
   exception and must never be loaded by `index.html`.
2. **No build step.** Scripts are classic files sharing one `AL` namespace. That is what
   lets the game run from `file://` — do not turn them into ES modules.
3. **One change per pull request.** A tuning tweak and a new creature are two PRs.
4. **Tune, don't layer.** Most feel problems are fixed by changing a constant in the
   tuning table, not by adding a system.

## Setup

```bash
git clone https://github.com/ramparolkar29/abyss-lantern.git
cd abyss-lantern
npm install          # dev-only: playwright for the smoke test
npm run check        # static gate
npm test             # headless browser test
npm run shots        # regenerate docs/assets from the current build
```

To play while you work, either open `index.html` directly or run
`python -m http.server 8080 --bind 127.0.0.1` and open <http://127.0.0.1:8080>.

## Code style

- `var`, function declarations, no classes, no arrow functions in `js/` — the files target
  the widest possible browser base and read as one flat style.
- 2-space indent, no semicolon-free lines, single quotes in JS, no trailing whitespace.
- Comments explain **why** a constant or a guard exists, never what the next line does.
  Tuning constants get a unit: `/* m/s */`, `/* fuel/s */`.
- Visual work is judged on screen. If you change rendering, attach a screenshot to the PR.
  `npm run shots -- ../scratch/shots` produces the five documentation shots without touching
  `docs/assets`, and `npm test` prints the same luminance statistics for the live frames.

## Making a gameplay change

Every difficulty dial lives in one of three places:

| You want to change | Look at |
|---|---|
| fuel economy, damage, lure radius | `js/entities.js` (`updPlayer`, `PRED`) |
| how busy the water is | `js/world.js` (`step`, `ensure`, the `ZONES` table) |
| how the frame looks | `js/render2d.js` (scene) and `js/postfx.js` (composite) |

Then run `npm test` and read the reported luminance statistics: `avg` is overall exposure,
`blown` is the fraction of near-white pixels. A change that pushes `blown` above ~0.02 in
the flare state is too bright, and an `avg` under 15 in play means the abyss stopped reading.

## Pull request checklist

- [ ] `npm run check` and `npm test` pass
- [ ] No new runtime dependency, no new network request
- [ ] Works from `file://` as well as over HTTP
- [ ] Portrait and landscape phone layouts unaffected (or a screenshot showing the change)
- [ ] `README.md` and `docs/ARCHITECTURE.md` updated if a knob or module moved
- [ ] A note in `CHANGELOG.md` under *Unreleased*

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/), scoped to the effect:
`fix(entities): stop viper lunges retriggering the flare sound`,
`feat(postfx): quarter-res bloom tap`, `docs: correct the drain rate table`.

## Reporting problems

Open a [bug report](https://github.com/ramparolkar29/abyss-lantern/issues/new/choose)
with the browser, OS, GPU if you know it, and what you were doing. A repro depth or elapsed
time helps a lot — the world is seeded from `Math.random()`, so runs are not repeatable
unless you say roughly when it happened.

Security issues go through [SECURITY.md](SECURITY.md), not a public issue.
