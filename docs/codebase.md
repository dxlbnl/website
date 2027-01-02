# Codebase Reference

> Where things are. When this page and the code disagree, the code is right.

---

## Routes

All routes live under `src/routes/`. SvelteKit layout groups:
- `(console)/` — public site, wrapped in `Nav` + `Footer`
- `(private)/` — admin and invoices, everything below `/admin/` is guarded in `src/hooks.server.ts`
- No group — API endpoints, CV, sitemap, error page

### Public routes (`/(console)/`)

| Route | File(s) | What it does | Prerendered? |
|-------|---------|--------------|-------------|
| `/` | `+page.svelte`, `+page.server.ts` | Homepage: hero + product grid + project grid + notes grid (6 each); products from `loadProducts`, the rest from `import.meta.glob` | No, cached for a minute |
| `/notes/` | `+page.svelte`, `+page.ts` | All notes sorted newest-first, with tag filtering | Yes |
| `/notes/[slug]/` | `+page.svelte`, `+page.server.ts`, `+page.ts` | Individual note rendered from mdsvex, with a link to its product | Yes (DB read at build) |
| `/notes/rss.xml` | `+server.ts` | RSS feed for notes | Yes |
| `/catalogue/` | `+page.svelte`, `+page.server.ts` | Product grid (available first, then coming-soon, then sold-out) | No, cached for a minute |
| `/catalogue/[id]/` | `+page.svelte`, `+page.server.ts`, `+page.ts`, `Pricebox.svelte` | Product detail + Stripe Checkout button | No, cached for a minute |
| `/projects/` | `+page.svelte`, `+page.ts` | Project showcase list | Yes |
| `/projects/[slug]/` | `+page.svelte`, `+page.ts` | Individual project | Yes |
| `/mailings/` | `+page.svelte`, `+page.server.ts` | Mailing archive — filter by `mailingBroadcasts` (DB, not frontmatter); `prerender = true` | Yes (DB read at build) |
| `/mailings/[slug]/` | `+page.svelte`, `+page.server.ts` | Server load: DB check + `entries()` + renders the email via `MailingTemplate.svelte` and returns the HTML string; page renders an iframe srcdoc with that HTML so the archive matches the email exactly. 404 unless slug has a `mailingBroadcasts` row; `prerender = true` | Yes (DB read + email render at build) |
| `/share/` | `+page.svelte`, `+page.ts` + many `.svelte` | WebRTC P2P transfer tool | Yes |
| `/about/` | `+page.svelte` | About page | Yes |
| `/contact/` | `+page.svelte` | Contact page | Yes |
| `/legal/` | `+page.svelte` | Legal index | Yes |
| `/legal/[slug]/` | `+page.svelte`, `+page.ts` | Individual legal document | Yes |
| `/order/success/` | `+page.svelte`, `+page.server.ts` | Post-checkout success page | No |
| `/order/status/` | `+page.svelte`, `+page.server.ts` | One order, opened with the link from the confirmation email. Never cached or measured | No |
| `/order/cancel/` | `+page.svelte` | Post-checkout cancel page | Yes |

### Private routes (`/(private)/`)

| Route | File(s) | What it does |
|-------|---------|--------------|
| `/admin/` | `+page.svelte`, `+page.server.ts` | Admin dashboard | 
| `/admin/orders/` | `+page.svelte`, `+page.server.ts` | Order list; set the fulfillment status here, the customer sees it at `/order/status/` |
| `/admin/products/` | `+page.svelte`, `+page.server.ts` | Price, status, stock and Stripe product of every product |
| `/admin/analytics/` | `+page.svelte`, `+page.server.ts` | Pageviews and email opens |
| `/admin/mailings/` | `+page.svelte`, `+page.server.ts` | Mailing list; shows broadcast + open counts |
| `/admin/mailings/[slug]/` | `+page.svelte`, `+page.server.ts` | Mailing detail + Send button |
| `/invoices/` | `+page.svelte`, `+page.ts` | Invoice list |
| `/invoices/[invoicenr]/` | `+page.svelte`, `+page.ts` | Invoice PDF renderer (dev only, 404 in production) |

### CV

| Route | File(s) | What it does |
|-------|---------|--------------|
| `/cv/` | `+page.svelte`, `+page.ts` | CV page with print/export; data from `src/lib/ui/CV.svelte` |

### API routes (`/api/`)

| Endpoint | Method | What it does |
|----------|--------|--------------|
| `/api/checkout` | POST | Creates Stripe Checkout session; sets price, VAT, shipping and allowed countries for the chosen region |
| `/api/stripe-webhook` | POST | Handles `checkout.session.completed`; writes `orders` row and lowers the stock; sends confirmation email via Resend |
| `/api/resend-webhook` | POST | Handles Resend open events of mailings; writes `emailOpens` row, without the address |
| `/api/cleanup` | GET | Daily cron (`vercel.json`): deletes visits and opens older than 2 years, the period in the privacy policy |
| `/api/subscribe` | POST | Adds email to Resend contacts (+ segment if `RESEND_SEGMENT_ID` set) |
| `/api/og` | GET | Generates OG image via satori + resvg |
| `/api/share` | POST | Creates a WebRTC signaling session in `shareSessions` |
| `/api/share/[id]` | GET, PUT, PATCH, DELETE | Status of a session, ask to join, approve or deny, end it. The `x-share-key` header shows which side is asking |
| `/api/share/pending` | GET | Lists an invite for a device and open sessions nearby |

### Other

| Route | Purpose |
|-------|---------|
| `/sitemap.xml` | Sitemap generator (excludes mailings, invoices, admin) |
| `+error.svelte` | Global error page |
| `+layout.svelte` | Root layout (theme provider, analytics) |
| `+layout.ts` | Root loader (nothing currently) |

---

## Content system

All content is Markdown with YAML frontmatter. Loaded at build time via `import.meta.glob(..., { eager: true })`. 

| Content dir | Type | TS interface | Route |
|-------------|------|-------------|-------|
| `/content/notes/*/index.md` | Notes (one dir per note, holds media) | `NoteFrontmatter` | `/notes/[slug]/` |
| `/content/products/*.md` | Products | `ProductFrontmatter` | `/catalogue/[id]/` |
| `/content/projects/*.md` | Projects | `ProjectFrontmatter` | `/projects/[slug]/` |
| `/content/mailings/*.md` | Mailings | `MailingFrontmatter` | `/mailings/[slug]/` |
| `/content/invoices/*.md` | Invoices | `InvoiceFrontmatter` | `/invoices/[invoicenr]/` |
| `/content/legal/*.md` | Legal docs | `LegalFrontmatter` | `/legal/[slug]/` |

All interfaces defined in **[src/lib/types.ts](../src/lib/types.ts)**. Extend there first.

Note slug comes from the directory name (`/content/notes/006-syncing.../` → slug `006-syncing...`). Numeric prefix parsed as `idx` for sorting.

---

## Database

**Drizzle ORM + PostgreSQL (Neon).** Schema: `src/lib/server/db/schema.ts`. Client: `src/lib/server/db/index.ts`, a pool of normal connections, so transactions work. Only `middleware.ts` still writes over HTTP, because it runs on the edge.

| Table | Purpose | Key columns |
|-------|---------|-------------|
| `orders` | Stripe orders | `stripeSessionId`, `productId`, `status` (pending/paid/failed), `fulfillmentStatus`, `shippingAddress` (JSON), `isPreorder` |
| `shopProducts` | What a product costs and whether it is for sale | `productId`, `status`, `priceIncl`, `priceExcl`, `stripeProduct`, `stock` (empty is not counted) |
| `mailingBroadcasts` | Resend broadcast records | `slug`, `broadcastId`, `recipientCount`, `sentAt` |
| `emailOpens` | Email open events (Resend webhook) | `resendEmailId`, `broadcastId`, `openedAt` (`recipientEmail` is no longer filled) |
| `pageviews` | Page views, written by `middleware.ts` | `path`, `referrer`, `visitedAt`, `sessionId`, `visitorHash`, `country`, `city`, device columns |
| `shareSessions` | WebRTC signaling blobs | `id` (8-char), `offer`, `answer`, `approved`, `createdAt` (removed after 10 minutes, in code) |

To change a table: edit the schema, run `pnpm db:generate`, commit the new file in `drizzle/`, then run `pnpm db:migrate`. Migrations never run by themselves on Vercel. `pnpm db:studio` shows the data. See [dev-site.md](dev-site.md) for the databases.

---

## UI components

Shared components come from [`@dxlbnl/ui`](expertise/dxlbnl-ui.md). In `src/lib/ui/` is only what belongs to this site:

| Component | Purpose |
|-----------|---------|
| `CV.svelte` | CV layout |
| `Footer.svelte` | Site footer |
| `ImageCarousel.svelte` | Swipeable images |
| `MiniBarChart.svelte` | Bar chart in the admin analytics |
| `ProductCta.svelte` | Link from a note to its product |
| `SEO.svelte` | Meta tags, OG image, canonical URL, JSON-LD |
| `SubscribeForm.svelte` | Newsletter form (POSTs to `/api/subscribe`) |

---

## Key utilities (`src/lib/utils/`)

| File | Exports | Purpose |
|------|---------|---------|
| `image.ts` | `resolveLogImage`, `resolveProductImage`, `resolveProjectImage`, `vercelImg`, `vercelSrcset` | Maps relative `media/` paths to `/static/images/` WebP paths; wraps Vercel image optimization |
| `location.ts` | `getRegion`, `countriesIn`, `isEU` | Regions `NL \| EU \| World` and the countries in them |
| `fmt.ts` | `fmtDate`, `fmtCents` and others | Date and EUR currency formatters |
| `auth.ts` | `createAdminSession`, `verifyAdminSession` | Signed admin session cookie |
| `product.svelte.ts` | `useProduct` | Price, VAT label, stock and button text for a region |
| `clipboard.ts` | `copyToClipboard` | Async clipboard write helper |

---

## Email (`src/lib/email/`)

| File | Purpose |
|------|---------|
| `MailingTemplate.svelte` | Full mailing layout — used for both Resend sends and the `/mailings/[slug]/` archive view |
| `OrderConfirm.svelte` | Order confirmation email (sent after Stripe webhook) |
| `EmailCta.svelte` | CTA button component for use inside email templates |
| `render.ts` | Server-side Svelte SSR → HTML string; rewrites image paths to absolute URLs; replaces unsubscribe placeholder |
| `image.ts` | Email-specific image URL resolution (absolute Vercel-optimised URLs) |

---

## Invoice system (`src/lib/invoice/`)

| File | Purpose |
|------|---------|
| `calculations.ts` | VAT and totals math (BTW, btw_verlegd, line item sums) |
| `pdf-generator.ts` | DOM-measurement binary search to split invoice content across pages |
| `index.ts` | Entry point; orchestrates render + pagination + QR code generation |

---

## Image pipeline

1. Place originals in `/content/<type>/<slug>/media/` (any format).
2. Run `pnpm optimize` (also runs automatically as part of `pnpm build`).
3. WebP output lands in `/static/images/<type>/<slug>/`.
4. Reference via `resolveLogImage` / `resolveProductImage` / `resolveProjectImage` from `src/lib/utils/image.ts`.

Do **not** put images directly in `/static/` — they won't be processed.

---

## Environment variables

| Variable | Required | Purpose |
|----------|----------|---------|
| `DATABASE_URL` | Yes | Neon PostgreSQL connection string |
| `STRIPE_SECRET_KEY` | Yes | Stripe API key (server-only) |
| `SHIPPING_PRICE_NL` | Yes | NL shipping rate in EUR cents |
| `SHIPPING_PRICE_EU` | Yes | EU shipping rate in EUR cents |
| `SHIPPING_PRICE_WORLD` | Yes | World shipping rate in EUR cents |
| `RESEND_API_KEY` | Yes | Resend API key |
| `RESEND_SEGMENT_ID` | No | Resend audience segment ID for subscribers |
| `RESEND_FROM` | Yes | Sender address for transactional emails |
| `ADMIN_TOKEN` | Yes | Password for `/admin/`, and the key that signs the session |
| `STRIPE_WEBHOOK_SECRET` | Yes | Stripe webhook signing secret |
| `RESEND_WEBHOOK_SECRET` | Yes | Resend webhook signing secret |
| `RESEND_REPLY_TO`, `RESEND_ADMIN_EMAIL` | No | Reply address, and who hears about a new order |
| `VISITOR_HASH_SALT` | Yes | Salt for the daily visitor hash |
| `PUBLIC_SITE_URL` | Yes | Address of the site |
| `PUBLIC_COUNTRIES_EU`, `PUBLIC_COUNTRIES_WORLD` | Yes | Countries we ship to, comma-separated |

All accessed via `$app/env/private`, and declared in `src/env.ts`. Never import env in `+page.ts` client-side loaders.

---

## Controlled vocabularies

**Tags** (`src/lib/content/tags.ts`): three groups — `stack`, `domain`, `hardware`. All tags must exist here with exact casing before use in frontmatter. `tags.test.ts` enforces this.

**Note kinds**: `BUILD`, `HARDWARE`, `TALK`, `PROJECT-LOG`, `OPEN-SOURCE` — uppercase, used as badge labels.

When adding tags or kinds: update `tags.ts` **and** `CLAUDE.md` **and** `content/templates/Note.md` together.
