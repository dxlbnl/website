# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev          # Start dev server
pnpm build        # Optimize images then build (runs pnpm optimize first)
pnpm preview      # Preview production build
pnpm check        # TypeScript type checking via svelte-check
pnpm lint         # Prettier check + ESLint
pnpm format       # Format all files with Prettier
pnpm test         # Run unit tests once (CI mode)
pnpm test:unit    # Run unit tests in watch mode
pnpm db:migrate   # Create or update the tables in the database of DATABASE_URL
pnpm optimize     # Convert the images in /content to WebP in /static
```

## Stack

- **SvelteKit 3 + Svelte 5** (uses runes: `$props()`, `{@render}`)
- **mdsvex** - Markdown files are processed as Svelte components; `.md` and `.svx` extensions are both valid
- **Adapter**: `adapter-vercel` with prerender/static output
- **TypeScript** strict mode, `bundler` module resolution

## How we work

- Every change goes through a pull request to `main` with green checks. What lands on `main` is live right away, so merge only when Dexter says so.
- This repository is public. Keep a security problem out of issues, commits and pull requests until the fix is live.
- Do what was asked and nothing next to it. Propose a follow-up separately.
- Run `pnpm check` and `pnpm test` before you deliver. `cp .env.example .env` gives the settings they need. Only `pnpm build` compiles the notes. It needs a Postgres database with the tables from `pnpm db:migrate`, and a local one will do.
- Behaviour you change gets a test, next to the source. In a route folder the name has no `+`, such as `page.server.test.ts`.

## Rules for the code

- Svelte 5 runes only. `type` over `interface`. Plain CSS with variables, no Tailwind.
- Public pages use components from `@dxlbnl/ui`, and are prerendered. A page that shows a price or stock exports `cachedPage` from `#lib/server/cached-page.ts` instead: Vercel renews it every minute.
- Import from `src/lib` with `#lib/` and the file extension, such as `#lib/types.ts`.
- Change a table through the schema and `pnpm db:generate`. Run migrations on the live database only when Dexter says so.
- The text of a product is in `content/products/`, its price, status, stock and Stripe product in the table `shop_products`. Load both together on the server with `loadProduct` from `#lib/server/products.ts`.
- A public API route limits requests with `rateLimit` from `#lib/server/ratelimit.ts`.
- Everything below `/admin/` is guarded in `src/hooks.server.ts`. Keep new private pages there.
- A note can import components, so search `content/` as well as `src/` before you remove one.

## Architecture

More detail is in [docs/](docs/README.md).

### Content System

All dynamic content lives in `/content/` as Markdown files with YAML frontmatter. TypeScript interfaces for all frontmatter types are in [src/lib/types.ts](src/lib/types.ts): `ProductFrontmatter`, `NoteFrontmatter`, `ProjectFrontmatter`, `MailingFrontmatter`, `LegalFrontmatter`, `InvoiceFrontmatter`.

Content is loaded at build time via `import.meta.glob(..., { eager: true })` - this is how SvelteKit generates static pages from markdown.

### Routing

File-based routes under `src/routes/`:

- `/(console)/` - main public section (notes, projects, catalogue, mailings)
- `/(console)/catalogue/[id]` - individual product pages, text from `/content/products/`, prices from the database
- `/(console)/projects/[slug]` - project pages, data from `/content/projects/`
- `/(console)/notes/[slug]` - notes, data from `/content/notes/*/index.md`
- `/(private)/invoices/[invoicenr]` - invoice view/export, data from `/content/invoices/`

Each dynamic route has a `+page.ts` loader that reads the matching markdown file and returns typed frontmatter.

### Image Pipeline

Images live in `/content/`, next to the text or in a `media/` folder. The `pnpm optimize` script (run automatically as part of `pnpm build`) converts them to WebP and outputs to `/static/images/`. The `src/lib/utils/` helpers resolve the correct static path at runtime.

### Invoice System

Multi-page PDF generation lives in `src/lib/invoice/`. Key detail: pagination uses binary search to fit content per page. Supports Dutch VAT (BTW) formatting and QR code payment links.

## Code Style

Prettier config (enforced by lint): **tabs**, **single quotes**, print width 100, no trailing commas. ESLint uses flat config (`eslint.config.js`) with svelte + typescript-eslint plugins.

## Content types, voice, and cross-posting

The site is a personal logbook first — content is for documenting the work, not for selling. Four content types, each with a defined role:

| Type                                | Role                                                                                                                                       | Length                    | Cross-post?             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- | ----------------------- |
| **Notes** (`/content/notes/`)       | Long-form logbook: build logs, schematics, post-mortems, deep-dives. The meat.                                                             | 600–2500 words            | Yes — see playbook      |
| **Projects** (`/content/projects/`) | Evergreen showcase for shipped software/hardware experiments.                                                                              | Tight description + links | One-off launch post     |
| **Products** (`/content/products/`) | Storefront. Feature/benefit, but in voice.                                                                                                 | Long technical            | Launch post per SKU     |
| **Mailings** (`/content/mailings/`) | Warm recap for opted-in subscribers. The page is just the email's "view in browser" archive — it is `noindex` and kept out of the sitemap. | 300–600 words             | Never (private channel) |

### Voice

Audience is generalist makers **and** Eurorack folk — a synth builder and a homelab/3D-print reader should both feel addressed.

- **First person, plain language.** "I built…", not "Dexterlabs presents…".
- **Technical specificity is a feature** — name parts, currents, libraries, branch names. The reader is also a maker.
- **Bridge freely** — a Eurorack post can mention 3D-printed brackets; a code post can mention the bench it runs on.
- **No corporate-speak.** "Coming soon" is fine; "excited to announce" is not.
- **Avoid AI tells** — inflated symbolism, "transforms your X", em-dash overuse, rule-of-three filler, "it's not just X, it's Y" parallelisms, vague attributions. Use the `humanizer` skill when drafting.
- Reference tone: `content/notes/003-conduit-pdx1/index.md` and `content/mailings/001-the-lab-is-open.md`.

### Tags and note `kind`

Tags must come from the controlled vocabulary in [src/lib/content/tags.ts](src/lib/content/tags.ts) — exact casing, no ad-hoc additions without adding them there first. `tags.test.ts` enforces this. Note `kind` is one of: `BUILD`, `HARDWARE`, `TALK`, `PROJECT-LOG`, `OPEN-SOURCE`. When these conventions change, update `tags.ts`, this file, **and** `content/templates/Note.md` together — the Obsidian template is the source of truth for hand-authored notes.

### Cross-post playbook

Site is canonical; every platform gets a tailored teaser linking back. No X/Mastodon/Bluesky.

- **Reddit** — primary off-site channel. Self-posts with the build story in-thread, link at the bottom; never bare link-posts. One subreddit at a time, rotate. Targets: hardware/modular → r/synthdiy, r/modular, r/synthesizers, r/diyelectronics, r/electronics, r/PrintedCircuitBoard; maker → r/3Dprinting, r/homeassistant; software → r/webdev, r/typescript, r/javascript.
- **Instagram** — visual-first carousels (PCB shots, scope traces, finished module). Caption = lede + 2-3 sentences, link in bio.
- **Facebook groups** — synth-DIY groups only, not personal feed. Photo + 1-2 paragraphs + link.
- **LinkedIn** — only software/engineering Notes. Frame as "what I learned building X".
- **HN** — rare, only substantial software-leaning Notes. Bare title, no marketing.
