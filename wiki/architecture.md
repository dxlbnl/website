# Architecture

## Tech stack

- **Language**: TypeScript 6.x (strict mode, `bundler` module resolution)
- **Runtime / platform**: Node 20 LTS; deployed to Vercel Edge / Serverless
- **Framework**: SvelteKit 2 + Svelte 5 (runes API)
- **Templating**: mdsvex — Markdown files processed as Svelte components (`.md` and `.svx`)
- **Database**: Neon PostgreSQL (serverless), accessed via Drizzle ORM
- **Payments**: Stripe (Checkout Sessions, Webhooks)
- **Email**: Resend (transactional + broadcasts)
- **Hosting**: Vercel (`adapter-vercel`)

## Package manager (binding)

> Agents must use **only** this package manager. Do not substitute another even if
> tutorials, generated configs, or model priors suggest one.

- **Package manager**: pnpm (use only this — not npm, not yarn)

## Test setup

- **Test runner**: Vitest
- **Test command**: `pnpm test` (runs once, CI mode)
- **Watch mode**: `pnpm test:unit`
- **Type check**: `pnpm typecheck` (`svelte-kit sync && svelte-check --tsconfig ./tsconfig.json`)
- **Test file location**: co-located `*.test.ts` next to source (e.g. `src/lib/content/tags.test.ts`, `src/routes/(console)/share/share.test.ts`)
- **Test file naming in routes**: do NOT prefix test files with `+` — SvelteKit reserves `+` for route files. For a route like `+page.server.ts`, the test is `page.server.test.ts` (no `+`).
- **Integration tests**: `*.integration.test.ts` (e.g. `share.integration.test.ts`)

## CI / deploy gates

- **GitHub Actions**: `.github/workflows/ci.yml` — runs `pnpm typecheck` then `pnpm test` on every push and PR to `main`. No secrets required (tests are mocked).
- **Vercel build gate**: `vercel.json` sets `"buildCommand": "pnpm test && pnpm build"` — Vercel blocks the deploy if tests fail.

## Project structure

```
content/              # All site content as Markdown (never put content in src/)
  notes/*/index.md    # Long-form notes (one dir per note, holds media too)
  products/*.md       # Product listings
  projects/*.md       # Project showcase
  mailings/*.md       # Newsletter archive
  invoices/*.md       # Private invoice files
  legal/*.md          # Legal pages

src/
  app.css             # Global CSS variables, typography, design tokens
  app.html            # HTML shell
  hooks.server.ts     # SvelteKit server hooks (CSP, etc.)
  lib/
    types.ts          # All frontmatter TypeScript types
    content/
      tags.ts         # Controlled tag vocabulary + NOTE_KINDS
      tags.test.ts    # Enforces tags are from vocabulary
    server/
      db/
        index.ts      # Drizzle client (Neon)
        schema.ts     # All DB tables
      analytics.ts    # Pure helpers: parseDeviceType, parseOs, parseBrowser, computeVisitorHash
      products.ts     # loadProduct(slug) — wraps import.meta.glob for content/products/*.md
    email/            # Svelte email components + render helper
    invoice/          # PDF generation (calculations, binary-search pagination)
    ui/               # Shared UI components
    utils/            # image.ts, location.ts, fmt.ts, auth.ts, product.svelte.ts
  routes/
    (console)/        # Public section — Nav + Footer layout
      +page.svelte    # Homepage (products + projects + notes preview)
      notes/          # Notes list + individual note
      catalogue/      # Product list + product detail + checkout
      projects/       # Projects list + individual project
      mailings/       # Mailing archive + individual issue
      share/          # WebRTC P2P share tool
      about/          # About page
      contact/        # Contact page
      legal/[slug]/   # Legal pages
      order/          # Order success / cancel pages
    (private)/        # Admin + invoices — password-protected
      admin/          # Orders, mailings admin
      invoices/       # Invoice list + PDF renderer
    api/              # Server-only API routes
      checkout/       # POST: create Stripe Checkout session
      stripe-webhook/ # POST: handle Stripe events (write order, send email)
      resend-webhook/ # POST: handle Resend open events
      subscribe/      # POST: add email to Resend contact/segment
      og/             # GET: generate OG image (satori)
      share/          # GET/POST: WebRTC signaling (create/poll/answer session)
    cv/               # CV page
    sitemap.xml/      # Sitemap generator
    +error.svelte     # Error page

static/               # Served as-is; images go here via pnpm optimize
  images/             # WebP images (generated — do not edit manually)
scripts/              # Build-time scripts (optimize-notes-images.js)
wiki/                 # Project spec (see wiki/INDEX.md)
```

## Rules (binding)

Standing constraints all future work MUST follow. This is the **propagation channel**:
agents read this page before writing code, so a convention only sticks if it lands here.
Each rule is one line, derived from a decision in `decisions.md`, and cites it (→ D<n>).
Keywords follow [RFC 2119](https://datatracker.ietf.org/doc/html/rfc2119) — **MUST**,
**MUST NOT**, **SHOULD**, **MAY** — reserve MUST for genuinely binding rules so the words
keep their weight. The **manager owns this list**: it promotes a reviewer-flagged
standing constraint into a rule when an item is done.

**Keep this list short.** It is an index of constraints, not the rationale — the "why"
lives in `decisions.md` via the link, and a bloated list erodes adherence. A rule may
carry an optional `applies:` scope when it is not universal.

- Svelte 5 runes API **MUST** be used throughout; no legacy `$:` reactivity or `on:event` syntax. (→ D1)
- **pnpm** **MUST** be used as the package manager; never npm or yarn. (→ D2)
- Public content routes **MUST** prerender and use `+page.ts` loaders; server code **MUST NOT** appear outside API routes and `/(private)/`. (→ D3)
- Utility-class CSS frameworks (Tailwind, UnoCSS, etc.) **MUST NOT** be used; semantic CSS with CSS variables only. (→ D4)
- `@dxlbnl/ui` components **MUST** be used on public routes; custom components **MUST NOT** be written when a library equivalent exists. applies: `src/routes/(console)/**` (→ D19)
- Mailings routes **MUST** use `+page.server.ts` with `prerender = true` and derive published state from `mailingBroadcasts`, not frontmatter. applies: `src/routes/(console)/mailings/**` (→ D7)
- `loadProduct` **MUST** be imported from `$lib/server/products`; never inline `import.meta.glob` for products in route handlers. applies: `src/routes/api/checkout/**` (→ D18)
- Public API rate limiting **MUST** use `@vercel/firewall` `checkRateLimit()` (fail-open on error); never an in-memory Map or ad-hoc store. applies: `src/routes/api/**` (→ D20)
- SvelteKit server files **SHOULD** use `$env/static/private` for secrets (build-time inlining via Vite). (→ D8)
- Agents **MUST NOT** read `node_modules/` to understand library APIs; use `wiki/expertise/` pages or official docs instead.
