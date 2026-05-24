---
id: B33
title: Remove orphaned static/fonts/JetBrainsMono-Bold.ttf
type: chore
priority: low
flags: []
created: 2026-05-24
---

## Description

`static/fonts/JetBrainsMono-Bold.ttf` ships to Vercel on every build but is never used. The site loads JetBrains Mono from the `@fontsource/jetbrains-mono` package — `src/routes/+layout.svelte` imports the latin 400 and 500 weights, and `--mono` in `src/app.css` points at `"JetBrains Mono"`. This static file is the 700 (Bold) weight, which nothing imports, and no code references its `/fonts/` path. Delete the file (and the now-empty `static/fonts/` dir).

## Notes

- Surfaced 2026-05-24 by Dexter ("do we need the font in static?") while running B22.
- Verified orphan: `grep -rn` over `src/` finds no reference to `/fonts/JetBrainsMono-Bold.ttf`; the only `/fonts/` mention is a `shouldTrack()` test fixture in `src/middleware.test.ts` (a hypothetical path, not this file).
- `src/lib/ui/cv-design.html` loads JetBrains Mono from Google Fonts CDN — also not from static. (cv-design.html is a design mockup, not a served route.)
- After deleting, confirm `static/fonts/` has no other files; remove the dir if empty.
- Same theme as B22 (static-root cleanup) but kept separate to avoid B22 scope creep.
