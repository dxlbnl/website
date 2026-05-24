# B29: Add SEO component to /cv/ and include it in sitemap

## Context

`/cv/` (`src/routes/cv/+page.svelte`) is the only public route with **no** SEO
metadata: no `<title>`, no meta description, no Open Graph tags, no canonical/JSON-LD,
and no presence in `sitemap.xml`. Every other public page renders the shared
`src/lib/ui/SEO.svelte` component (see `/about/`, `/projects/`, `/catalogue/`,
`/notes/[slug]/`, `/mailings/` etc.) and every static public page is listed in the
sitemap's `staticPages` array. This item closes that gap so the CV page is discoverable
and produces correct social previews.

This supports requirement **R22** (the site generates a `sitemap.xml`). It does not
touch **R23** (OG-image generation) — the `/api/og` endpoint already produces the image
URL the SEO component references; no regeneration is in scope here.

The `SEO.svelte` component takes `title`, `description`, `image`, `type`
(`'website' | 'article' | 'product'`, defaulting to `'website'`), and other optional
props. It emits, inside `<svelte:head>`: `<title>`, `<meta name="description">`,
`<meta name="author">`, the Open Graph block (`og:type`, `og:url`, `og:title`,
`og:description`, `og:image`, …), the Twitter block, and a JSON-LD `<script>`. For
`type="website"` it emits `<meta property="og:type" content="website">`. The page title
in `<title>` is `"<title> | Dexterlabs"` unless the title is exactly `"Dexterlabs"`.

**Decided copy (implementation values).** The copy was drafted via the copywriting
skill and Dexter chose the name-forward variant (2026-05-24). The implementer MUST use
these exact prop values on the `<SEO>` call:

```svelte
<SEO
  title="CV"
  description="Alexander Esselink, fullstack web developer in Delft. 13+ years in TypeScript, React and Svelte, building data tools at FIOD and running Dexterlabs."
  type="website"
/>
```

- `title="CV"` renders `<title>CV | Dexterlabs</title>`.
- `description` is the exact string above — copy it verbatim from this spec (it is the
  single source of truth; do not re-derive it).
- `type="website"` is passed **explicitly** for clarity. It is also the component's
  default, so the rendered head is identical whether it is passed or omitted; B29-R1
  asserts the observable rendered tag (`og:type` = `website`), not the source spelling.

Note that these are **implementation values**, not test oracles. B29-R1 deliberately
asserts a *non-empty, CV-relevant* description rather than an exact-string match — an
exact-equality assertion in a test would be brittle. The exact string is fixed here so
the implementer renders the chosen copy, while the test contract stays resilient to
future copy edits.

Related pages:
- Item card: `wiki/backlog/doing/B29-cv-seo-and-sitemap.md`
- Requirements: R22 (sitemap), R23 (OG images, out of scope) in `wiki/requirements.md`
- Architecture & binding Rules: `wiki/architecture.md`
- SEO checklist: `wiki/expertise/website-audit.md`

Source files in scope:
- `src/routes/cv/+page.svelte` — add the SEO component here.
- `src/routes/sitemap.xml/+server.ts` — add `/cv/` to the `staticPages` array (lines 41–49).
- `src/lib/ui/SEO.svelte` — consumed unchanged; **must not** be modified by this item.

Rules compliance notes (from `architecture.md`):
- **D3 (prerender + `+page.ts`)**: `/cv/` is a public route. It already prerenders via
  the root `src/routes/+layout.ts` (`export const prerender = true`) and loads via
  `src/routes/cv/+page.ts` (a `+page.ts`, no server code). This item adds only a
  head-rendering component and must not introduce `+page.server.ts`, an API call, or
  `export const prerender = false` on the CV route.
- **D19 (`@dxlbnl/ui` on public routes)**: that rule's scope is `applies:
  src/routes/(console)/**`. `/cv/` lives at `src/routes/cv/`, outside that scope.
  Regardless, `SEO.svelte` is a head-metadata component with no visual surface and no
  `@dxlbnl/ui` equivalent; the rule is not engaged. This item must use the existing
  shared `$lib/ui/SEO.svelte` and must not write a custom SEO/meta component.

> In this page, the keywords MUST, MUST NOT, SHOULD, and MAY are used as defined in
> RFC 2119 — they mark genuine requirements, not emphasis.

## Requirements

### B29-R1: CV page renders the SEO component with a website-type document head
The `/cv/` page MUST render the shared `$lib/ui/SEO.svelte` component with a non-empty
`title`, a non-empty `description`, and an effective `type` of `website`.

- Scenario: Title tag is present
  GIVEN the `/cv/` route component
  WHEN it is rendered
  THEN the document head contains a `<title>` element whose text is non-empty and ends
  with `"| Dexterlabs"` (the component appends `" | Dexterlabs"` to any title other than
  the bare `"Dexterlabs"`).

- Scenario: Meta description is present
  GIVEN the `/cv/` route component
  WHEN it is rendered
  THEN the document head contains a `<meta name="description">` element whose `content`
  attribute is a non-empty string describing the CV (e.g. engineering background / work
  history).

- Scenario: Open Graph type is website
  GIVEN the `/cv/` route component
  WHEN it is rendered
  THEN the document head contains `<meta property="og:type" content="website">`.

### B29-R2: CV page obtains its head metadata from the shared SEO component
The `/cv/` page MUST obtain its head metadata from the shared `$lib/ui/SEO.svelte`
component.

- Scenario: SEO component is imported and used
  GIVEN the source of `src/routes/cv/+page.svelte`
  WHEN its imports and markup are inspected
  THEN it imports the default export from `$lib/ui/SEO.svelte` and references that
  component in its template.

- Scenario: Shared component is the source of the Open Graph block
  GIVEN the rendered `/cv/` head from B29-R1
  WHEN the Open Graph tags are inspected
  THEN the standard `og:site_name` tag emitted by `SEO.svelte`
  (`<meta property="og:site_name" content="Dexterlabs">`) is present, confirming the
  shared component produced the head (rather than partial hand-rolled tags).

### B29-R3: CV route remains prerendered through the root-layout setting
The `/cv/` route MUST remain prerendered through the existing root-layout setting
(inheriting `prerender = true` from `src/routes/+layout.ts`).

- Scenario: Route still inherits prerender=true
  GIVEN the `src/routes/cv/` directory after this item
  WHEN its route files are inspected
  THEN neither `cv/+page.ts` nor `cv/+page.svelte` overrides the inherited
  `prerender = true`, so the route continues to inherit `prerender = true` from
  `src/routes/+layout.ts`.

### B29-R4: /cv/ appears in the generated sitemap static-pages list
The generated `sitemap.xml` MUST include the `/cv/` page as a `<loc>` entry, added to
the `staticPages` array in `src/routes/sitemap.xml/+server.ts`.

- Scenario: Sitemap contains the CV URL
  GIVEN the `GET` handler in `src/routes/sitemap.xml/+server.ts` is invoked with a
  request whose `url.origin` is `https://example.test`
  WHEN the returned XML body is read
  THEN it contains exactly one `<loc>https://example.test/cv/</loc>` entry, wrapped in a
  `<url>…</url>` element with `<changefreq>weekly</changefreq>` like the other static
  pages, and the response `Content-Type` header is `application/xml`.

- Scenario: CV URL uses the trailing-slash, origin-prefixed form
  GIVEN the same invocation as above
  WHEN the CV `<loc>` is inspected
  THEN its value is `` `${origin}/cv/` `` (origin from the request, single trailing
  slash) — matching the existing entries such as `` `${origin}/about/` `` — and not a
  bare `/cv` without a trailing slash.

### B29-R5: CV page does not hand-author its own meta tags or SEO component
The `/cv/` page MUST NOT hand-author its own `<title>` / `<meta>` / JSON-LD tags or
define a custom SEO component.

- Scenario: No inline head tags or custom SEO component
  GIVEN the source of `src/routes/cv/+page.svelte` after this item
  WHEN its markup and the `src/routes/cv/` directory are inspected
  THEN the file contains no inline `<svelte:head>` block defining its own `<title>` or
  `<meta name="description">`, and no new SEO/meta component file is introduced for the
  CV route.

### B29-R6: CV route does not introduce server rendering or a prerender opt-out
The `/cv/` route MUST NOT introduce a `+page.server.ts`, server-side rendering, or an
explicit `prerender = false`.

- Scenario: No server loader or SSR opt-out is added
  GIVEN the `src/routes/cv/` directory after this item
  WHEN its route files are inspected
  THEN no `+page.server.ts` exists for the CV route, and neither `cv/+page.ts` nor
  `cv/+page.svelte` exports `prerender = false`.

## Out of scope

- OG-image generation or regeneration (`/api/og`, R23). The SEO component already
  derives the OG image URL; no image work is part of this item.
- Modifying `src/lib/ui/SEO.svelte` itself (new props, JSON-LD `@type` changes such as a
  `ProfilePage`/`Person` schema for the CV, Twitter-card tweaks). The CV uses the
  component as-is with `type="website"`.
- Any visual or content change to the CV page body (`CV.svelte`, `/content/cv.md`).
- SEO for any other route, and sitemap entries for anything other than `/cv/`.
- Robots/`noindex` handling for the CV page (it is indexable; `noindex` defaults to
  `false`).

## Open questions

- **(non-blocking — RESOLVED 2026-05-24)** Exact copy for the `description` prop.
  Resolved: the name-forward variant drafted via the copywriting skill, chosen by
  Dexter. The implementation value is:
  `"Alexander Esselink, fullstack web developer in Delft. 13+ years in TypeScript, React and Svelte, building data tools at FIOD and running Dexterlabs."`
  Recorded in the Context section as the canonical value. B29-R1 still asserts only a
  non-empty, CV-relevant description (not an exact-string match), so this copy is an
  implementation value, not a test oracle.
- **(non-blocking — RESOLVED 2026-05-24)** Whether `type="website"` is passed explicitly
  or left to the component default. Resolved: pass `type="website"` **explicitly** on the
  `<SEO>` call for clarity, alongside `title="CV"`. The rendered head is identical to the
  default, so B29-R1 (asserting `og:type` = `website`) is satisfied unchanged.

No blocking open questions — this item may advance to `test-writer`.
