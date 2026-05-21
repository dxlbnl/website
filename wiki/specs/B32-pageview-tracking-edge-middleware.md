# B32: Move pageview tracking to Vercel edge middleware

## Context

All public content routes are prerendered at build time and served as static files from
Vercel's CDN edge. `hooks.server.ts` is a SvelteKit server hook — it runs inside
Vercel serverless functions, not in front of CDN-cached static responses. As a result,
page visits to any prerendered route never pass through the hook, and only admin/API
routes (which are server-rendered) appear in the `pageviews` table. The tracking block
introduced in B12 is effectively dead for the majority of the site.

Vercel Edge Middleware runs _before_ the CDN cache, on every inbound request,
regardless of whether the response is served from a static asset or a serverless function.
Moving tracking there captures all real page visits.

The Neon HTTP driver (`@neondatabase/serverless`) provides a tagged-template SQL
function (`neon(DATABASE_URL)`) that connects over HTTP — no TCP socket, no Node.js
`net` module — making it compatible with the edge runtime. Drizzle ORM cannot be used
here because it requires a Node.js TCP connection.

Related pages:
- Item card: `wiki/backlog/doing/B32-pageview-tracking-edge-middleware.md`
- B12 spec (original tracking work): `wiki/specs/B12-analytics-schema-sessions-visitor-geoip-device.md`
- Architecture: `wiki/architecture.md`
- SvelteKit patterns: `wiki/expertise/sveltekit.md`

---

## Acceptance criteria

### 1. Package

1. `@neondatabase/serverless` is listed as a production dependency in `package.json`.
   The package is already present at `^1.1.0`; no install step is needed. The spec
   records this as a constraint so the implementer does not remove it.

### 2. Middleware file location and export shape

2. A file exists at `src/middleware.ts` (inside `src/`, not the project root). This is
   the conventional location for Vercel Edge Middleware in a SvelteKit project using
   `adapter-vercel`. The adapter copies the compiled output into Vercel's Build Output
   API alongside the serverless functions.

3. `src/middleware.ts` exports a **default function** with the following signature (the
   Vercel Edge Middleware interface):

   ```ts
   export default function middleware(request: Request): Response | Promise<Response>
   ```

   The function may also use `NextResponse` / `NextRequest` from `@vercel/edge` if
   preferred, but a plain `Request`/`Response` approach using the `neon` HTTP driver is
   acceptable and preferred to avoid importing framework-specific helpers.

4. The middleware exports a `config` object that limits invocation to HTML page requests
   (see criterion 10 for the exact matcher). Without a `config`, the middleware runs on
   every request including static assets, font files, and API calls, which would cause
   unnecessary DB writes and edge invocations.

   ```ts
   export const config = {
     matcher: [
       '/((?!api/|_app/|_vercel/|.*\\.(?:js|css|svg|png|webp|ico|woff2?|ttf|eot|otf|map|json|txt|xml)).*)$'
     ]
   }
   ```

   The exact regex may be adjusted by the implementer as long as criterion 10's
   exclusion list is respected.

### 3. Request filtering — which paths are tracked

5. The middleware tracks a request only when the path does **not** match any of the
   following prefixes or patterns. Requests matching any exclusion are passed through
   immediately without a DB write:

   | Exclusion | Reason |
   |-----------|--------|
   | `/api/` | API routes are server-rendered; tracking belongs to the route handler if needed |
   | `/_app/` | SvelteKit client-side JS and CSS bundles |
   | `/_vercel/` | Vercel internal (image optimisation proxy, etc.) |
   | `/.well-known/` | ACME and platform verification files |
   | Any path ending in `.js`, `.css`, `.svg`, `.png`, `.webp`, `.ico`, `.woff`, `.woff2`, `.ttf`, `.eot`, `.otf`, `.map`, `.json`, `.txt`, `.xml` | Static assets |

6. A request to `/notes/003-conduit-pdx1/` (an HTML page path with no file extension)
   **is** tracked — a row is inserted in `pageviews`.

7. A request to `/_app/immutable/entry/start.CUzNEGgZ.js` is **not** tracked — no DB
   write, the request is passed through unchanged.

8. A request to `/api/og?title=Hello` is **not** tracked — no DB write.

9. A request to `/favicon.ico` is **not** tracked — no DB write.

10. A request to `/sitemap.xml` is **not** tracked — no DB write.

### 4. Session cookie (`sid`)

11. On every tracked request where the incoming `Cookie` header does not contain a `sid`
    cookie, the middleware generates a new `sid` value using `crypto.randomUUID()` and
    attaches a `Set-Cookie` header to the response:

    ```
    Set-Cookie: sid=<uuid>; Path=/; HttpOnly; SameSite=Lax
    ```

    The cookie must **not** have a `Secure` flag set explicitly in the header string
    (Vercel's edge enforces HTTPS at the CDN level; `Secure` is harmless to include but
    the spec does not require it).

12. On tracked requests where a valid `sid` cookie is already present, the existing value
    is reused. No `Set-Cookie` header is emitted for `sid`.

13. Cookie mutation in edge middleware cannot use `event.cookies.set()` (that is a
    SvelteKit API unavailable in raw edge middleware). The `Set-Cookie` header must be
    set directly on the `Response` object returned by the middleware:

    ```ts
    const response = NextResponse.next()              // or new Response(null, { ... })
    response.headers.append('Set-Cookie', cookieStr)
    return response
    ```

    Alternatively, if the middleware constructs the response inline, the cookie is
    included in the initial `headers` argument to the `Response` constructor.

### 5. Visitor hash computation

14. The `visitorHash` is a SHA-256 hex digest of the concatenated string
    `ip + ua + date + salt`, identical to the `computeVisitorHash` function in
    `src/lib/server/analytics.ts`. The edge runtime provides `crypto.subtle.digest` via
    the Web Crypto API — no Node.js `crypto` module is needed.

15. The IP address is read from `request.ip` (Vercel's edge middleware augments the
    standard `Request` object with this property). If `request.ip` is `undefined` or
    empty, the middleware falls back to the value of the `x-forwarded-for` header (first
    segment before any comma). If that is also absent, an empty string `''` is used.

16. The `date` component of the hash is the current UTC date in `YYYY-MM-DD` format,
    computed as `new Date().toISOString().slice(0, 10)`.

17. `VISITOR_HASH_SALT` is read from `process.env.VISITOR_HASH_SALT` — **not** from
    `$env/static/private` (that SvelteKit virtual module is unavailable in edge
    middleware). If `process.env.VISITOR_HASH_SALT` is `undefined`, the middleware falls
    back to the known-insecure default `'dxlb-default-salt'` for local development
    parity.

18. When `process.env.VISITOR_HASH_SALT` equals `'dxlb-default-salt'` (either because
    the env var is unset and the fallback is used, or because the var is explicitly set
    to that value), the middleware emits `console.error` with the message:

    > `VISITOR_HASH_SALT is set to the insecure default value. Visitor hashes are predictable. Set a real secret in your environment.`

    Tracking still proceeds — the error is a warning, not a bail-out. This matches the
    behaviour specified in B16.

### 6. UA parsing

19. UA classification (device type, OS, browser) uses the same regex rules as
    `src/lib/server/analytics.ts`. Because `$lib` path aliases do not resolve in edge
    middleware, the middleware imports the helper functions via a **relative path**:

    ```ts
    import { parseDeviceType, parseOs, parseBrowser } from './lib/server/analytics.js'
    ```

    The analytics module must not contain any Node.js-only imports (it currently has
    none — only `crypto.subtle` from the Web Crypto API and pure string operations).

20. `parseDeviceType(ua)`, `parseOs(ua)`, and `parseBrowser(ua)` are called with the
    value of the `user-agent` request header, or `null` if the header is absent.

### 7. Geo headers

21. `country` is read from the `x-vercel-ip-country` request header (string or `null`).

22. `city` is read from the `x-vercel-ip-city` request header (string or `null`).

### 8. Referrer normalisation

23. The `referer` request header (note: the HTTP spec misspells "referrer") is parsed.
    If present and valid as a URL, only `origin + pathname` is stored (query string and
    fragment are stripped). If absent or not a valid URL, `null` is stored. This matches
    the existing behaviour in `hooks.server.ts`.

### 9. Database write

24. The pageview row is written using the Neon HTTP driver:

    ```ts
    import { neon } from '@neondatabase/serverless'

    const sql = neon(process.env.DATABASE_URL!)

    await sql`
      INSERT INTO pageviews (path, referrer, session_id, visitor_hash, country, city, device_type, os, browser)
      VALUES (
        ${path}, ${referrer}, ${sessionId}, ${visitorHash},
        ${country}, ${city}, ${deviceType}, ${os}, ${browser}
      )
    `
    ```

    Column names in the SQL must match the `pageviews` table schema exactly:

    | Column | Source |
    |--------|--------|
    | `path` | `new URL(request.url).pathname` |
    | `referrer` | normalised referer header (criterion 23) or `null` |
    | `session_id` | `sid` cookie value (existing or newly generated) |
    | `visitor_hash` | SHA-256 hex string (criterion 14) |
    | `country` | `x-vercel-ip-country` header or `null` |
    | `city` | `x-vercel-ip-city` header or `null` |
    | `device_type` | `parseDeviceType(ua)` result |
    | `os` | `parseOs(ua)` result |
    | `browser` | `parseBrowser(ua)` result |

    `id` and `visited_at` are auto-populated by the DB (`serial` PK and `defaultNow()`
    respectively) and must **not** be included in the INSERT.

25. The DB write is **fire-and-forget with error suppression** at the middleware level.
    A DB failure must not prevent the response from being returned to the client. The
    insert is wrapped in a `.catch(() => {})` or equivalent `try/catch` with no
    rethrow. This mirrors the current hooks.server.ts pattern.

26. `process.env.DATABASE_URL` is used to construct the Neon client. If the env var is
    absent (e.g. in a test environment without a DB), the middleware catches the
    resulting error at the insert level (criterion 25) and continues.

### 10. `hooks.server.ts` cleanup

27. The following items are **removed** from `src/hooks.server.ts` after the middleware
    is in place:

    - The `import { building } from '$app/environment'` statement.
    - The `import { db } from '$lib/server/db'` statement.
    - The `import { pageviews } from '$lib/server/db/schema'` statement.
    - The `import { parseDeviceType, parseOs, parseBrowser, computeVisitorHash } from '$lib/server/analytics'` statement.
    - The `import { VISITOR_HASH_SALT } from '$env/static/private'` statement.
    - The `sid` cookie read, generation, and `event.cookies.set()` call.
    - The `if (!building && ...)` tracking block and all code inside it.

28. The following items **remain** in `src/hooks.server.ts` unchanged:

    - The `palette` cookie read (`event.cookies.get('dxlb-palette')`).
    - The `resolve(event, { transformPageChunk: ... })` call with the palette injection.
    - All five security header assignments (`Strict-Transport-Security`, `X-Content-Type-Options`,
      `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).

29. After the removal, `src/hooks.server.ts` contains **only** the palette injection and
    security headers. It imports nothing beyond what those two responsibilities require.

### 11. Response pass-through

30. For non-tracked requests (those excluded by the matcher / filter), the middleware
    returns `NextResponse.next()` or an equivalent pass-through `Response` that forwards
    the original request to the next handler without modification.

31. For tracked requests, the middleware fetches the underlying response first
    (`NextResponse.next()` or `fetch(request)` equivalently), then attaches the
    `Set-Cookie` header for `sid` if needed, then returns. The DB write is initiated
    (fire-and-forget) before or after the response is assembled — either ordering is
    acceptable as long as the response is not held waiting for the DB.

### 12. Local development behaviour

32. In local development (`pnpm dev`), Vercel edge middleware does not run — SvelteKit's
    Vite dev server does not emulate it. This is expected and acceptable; tracking in
    local dev was already disabled by the `!building` guard in the old hook. The spec
    does not require a local-dev tracking fallback.

33. The `hooks.server.ts` after cleanup still runs in local dev (palette injection and
    security headers are preserved), but no tracking code exists there.

---

## Out of scope

- Tracking requests to `/(private)/admin/*` routes (admin analytics is the consumer of
  the data, not a source; admin traffic should not pollute the pageview table). Whether
  the matcher regex excludes `/admin/` is left to the implementer's judgement — the
  admin routes are server-rendered (not prerendered), so the middleware will intercept
  them. Adding `/admin/` to the exclusion list is recommended but not a hard criterion
  of this spec.
- Bot/probe filtering — that is a dashboard-level concern (B13 already groups probe
  traffic separately).
- Rate-limiting the DB writes.
- Batching multiple pageview inserts.
- Any changes to the `pageviews` schema — the table is used as-is from B12.
- Any changes to the analytics dashboard (`/admin/analytics`) — that reads from the
  same table and requires no changes.
- Migrating any other hook (admin auth guard, Stripe webhook, etc.) to middleware.
- Adding Vercel's `NextRequest`/`NextResponse` types as a dev dependency — plain
  `Request`/`Response` types from the TypeScript standard library are sufficient if the
  implementer avoids framework-specific helpers.

---

## Open questions

1. **`src/middleware.ts` vs project-root `middleware.ts`**: The item card says "project
   root" but the Vercel + SvelteKit convention for `adapter-vercel` places the middleware
   at `src/middleware.ts` (alongside `src/hooks.server.ts`). The adapter-vercel source
   makes no reference to a root-level `middleware.ts`, and Vercel's own SvelteKit
   quickstart examples use `src/middleware.ts`. This spec mandates `src/middleware.ts`.
   If the implementer discovers that the deployed build does not pick it up from `src/`,
   they should try the project root and file an update to this spec. **Not blocking** —
   the implementer can verify empirically.

2. **`request.ip` availability in edge middleware**: Vercel's edge runtime augments the
   `Request` object with an `ip` property. This is documented for `NextRequest` but not
   guaranteed for the plain `Request` type. If `request.ip` is `undefined`, the
   `x-forwarded-for` fallback (criterion 15) covers it. **Not blocking.**

3. **`NextResponse` vs plain `Response`**: The spec allows either. If the implementer
   uses plain `Response` (no `@vercel/edge` import), they must set the response body to
   `null` and status to `200` for pass-through, which may cause Vercel to serve an empty
   response instead of forwarding to the origin. The safest approach is `NextResponse.next()`
   from `@vercel/edge`. The implementer should confirm the correct pass-through pattern
   in the Vercel edge docs. **Not blocking** — this is an implementation detail.
