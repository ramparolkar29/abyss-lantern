# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| `main` (latest release) | yes |
| anything older | no — please reproduce on `main` first |

## What this project is

A static, client-only HTML5 game. It makes **no network requests**, stores only a single
integer in `localStorage` (`abyss-lantern.best.v1`), has no server, no accounts, no
cookies, no analytics and no third-party runtime code.

That also bounds what counts as a security problem here.

## Reporting a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/ramparolkar29/abyss-lantern/security/advisories/new)
— the form is on the repository's **Security** tab. Do not open a public issue.

Realistic candidates for this codebase:

- Anything that lets a maliciously crafted `index.html`, save blob or URL parameter run
  code in the page (the game parses no external data today, so a regression that starts
  doing so matters).
- A denial-of-service in the procedural systems — unbounded array growth, an entity loop
  that cannot terminate, or a resize path that exhausts GPU memory.
- Something in the CI workflow or the `start*.bat` helpers that executes unintended input.

You should hear back within 7 days. Expect a fix shipped to `main` within 30 days for
anything confirmed, and credit in the advisory if you want it.

## Out of scope

- Findings that require you to already control the served files (the game trusts its own
  source, like any static page does).
- Browser or WebGL implementation issues.
- "The game can be played offline and stores no data" — that is the design, not a flaw.
- Autoplay-audio and `localStorage` behaviour, which are browser policy.

## Hardening notes for anyone hosting this

Serve it as-is over HTTPS. If you embed it in a page with other origins, add a
`Content-Security-Policy` of `default-src 'self'; script-src 'self'; style-src 'self';
img-src 'self' data:; media-src 'none'; connect-src 'none'` — the game needs no relaxation
of that policy, so any request it makes after you set it is a bug worth reporting.
