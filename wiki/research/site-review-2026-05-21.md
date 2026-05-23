# Site Review — 2026-05-21

Six-dimensional review across architecture, performance, security, dev experience, content system, and SEO. Each dimension was reviewed by a dedicated agent. Findings marked with ★ were independently confirmed by multiple agents.

---

## Architecture

| Finding | Severity |
|---|---|
| `paginaType` typo in `InvoiceFrontmatter` (`src/lib/types.ts:67`) — should be `pageType` | High |
| ★ Homepage `prerender = false` (`(console)/+page.server.ts:14`) — was intentional, now ready to enable static generation | Medium |
| Dynamic routes with `entries()` missing explicit `export const prerender = true` (notes, projects, catalogue, legal slug routes) | Medium |
| `productModules` glob in `sitemap.xml/+server.ts:12` missing type parameter — no compile-time safety | Low |
| Silent `.catch(() => {})` swallows all DB insert errors in `hooks.server.ts:67` — analytics loss is invisible | Low |
| Mailings `entries()` is DB-dependent at build time — build breaks if DB is unavailable | Low |
| ~~No `(private)` group layout for `/invoices/`~~ — invoices are dev-only, never deployed live | N/A |

---

## Performance

| Finding | Severity |
|---|---|
| 18 MB of raw research images in `/static/Logo-research/` — shipped to Vercel on every deploy | High |
| `console.log(component, metadata)` in `src/routes/cv/+page.ts:15` — fires server-side on every CV page load in production | Medium |
| ★ `priceValidUntil: '2026-12-31'` hardcoded in `src/lib/ui/SEO.svelte:136` JSON-LD — goes stale at year-end | Medium |
| ★ Homepage `prerender = false` conflict — page is SSR when all its data is build-time available | Medium |
| Fonts imported without `font-display: swap` override — can cause CLS on first load | Low |
| `logo.png` and `dexter.png` in `/static/` not run through WebP optimize script — missed on every page load | Low |

---

## Security

| Finding | Severity |
|---|---|
| SSRF in `/api/og/+server.ts:45` — `image` query param is fetched without URL validation; open proxy/cloud metadata risk | High |
| No rate limiting on `/api/subscribe`, `/api/checkout`, `/api/share` — spam, cost abuse, session enumeration | High |
| WebRTC SDP data in `api/share/[id]/+server.ts:18` accessible without proving device ownership — exposes ICE candidates, IPs, network topology | High |
| Admin session cookie in `(private)/admin/+page.server.ts:19` missing `secure: true` — transmissible over HTTP | High |
| `VISITOR_HASH_SALT` falls back to hardcoded `'dxlb-default-salt'` in `hooks.server.ts:43` — privacy rotation silently broken in production | Medium |
| Custom Svix webhook verification in `api/resend-webhook/+server.ts:9` — `atob()` fails on non-base64 secrets; no startup guard if secret is empty | Medium |
| `/api/og` has no parameter length limits or request timeout — DoS via oversized title/subtitle strings | Medium |

---

## Dev Experience

| Finding | Severity |
|---|---|
| Zero tests for 6 of 8 API routes: checkout, subscribe, stripe-webhook, resend-webhook, og, share | High |
| No CI enforcement — no GitHub Actions workflow, no Vercel `buildCommand` running tests before deploy | High |
| `src/demo.spec.ts` is a Vitest scaffold leftover — pollutes test output, misleads test inventory | Medium |
| No `test:coverage` or standalone `typecheck` script in `package.json` — can't enforce either in CI | Medium |
| `oxlint` in devDependencies but not wired into any script — dead weight or forgotten integration | Low |

---

## Content System

| Finding | Severity |
|---|---|
| ★ `NoteFrontmatter.kind` typed as `string` not `NoteKind` in `src/lib/types.ts:25` — no compile-time enforcement of vocabulary | Medium |
| `tags.test.ts` validates tags but not `kind` values — a note with `kind: PROJECT_LOG` (wrong) passes silently | Medium |
| Component fallback renders `'LOG'` badge (`notes/+page.svelte:47`, `[slug]/+page.svelte:42`) but `'LOG'` is not in `NOTE_KINDS` — inconsistency | Low |
| `wiki/concepts/content-architecture.md` still documents the dropped Feed feature — stale | Low |

---

## SEO / Discoverability

| Finding | Severity |
|---|---|
| `src/routes/cv/+page.svelte` has no SEO component at all — no meta tags, no OG, no structured data, no canonical | High |
| `robots.txt` only disallows `/api/` — `/admin/` not blocked; crawl budget waste, surface exposure (`/invoices/` is dev-only, N/A) | Medium |
| ★ `priceValidUntil: '2026-12-31'` in product JSON-LD will invalidate rich snippets after year-end | Medium |
| `/cv/` route missing from sitemap (`sitemap.xml/+server.ts`) | Medium |
| Projects pass `type="article"` to SEO component but no `articleDate` — publish date dropped from schema | Medium |
| Legal pages share a single generic meta description — all four pages look identical in search results | Low |

---

## Next steps

Review findings above and decide which to file as backlog items via `/intake`. Suggested groupings:

- **Quick wins** (chores, single-file fixes): `paginaType` typo, `priceValidUntil` dynamic, `console.log` removal, `demo.spec.ts` deletion, robots.txt additions, `/cv/` in sitemap
- **Security track** (bugs): SSRF in `/api/og`, admin cookie `secure` flag, `VISITOR_HASH_SALT` guard
- **Type/test hygiene** (features/chores): `kind: NoteKind` type, `tags.test.ts` kind validation
- **Bigger items** (features): API endpoint test coverage, CI enforcement, rate limiting, WebRTC SDP auth
