# B18: Add rate limiting to public API endpoints

## Context

Three POST API routes accept unauthenticated public input and each incurs real cost or
leaks data when abused (see the item card `wiki/backlog/doing/B18-api-rate-limiting.md`):

- **`POST /api/subscribe`** — every request adds a contact to Resend. Unbounded, an
  attacker can flood the audience with junk/fake emails at zero cost to themselves.
- **`POST /api/checkout`** — every request creates a Stripe Checkout Session. Stripe
  bills per session, so unbounded session creation is a direct money-burn vector.
- **`POST /api/share`** — every request writes a `shareSessions` row; the companion
  `GET /api/share/[id]` and `GET /api/share/pending` routes can be polled to enumerate
  active sessions. Unbounded requests allow session enumeration and DB-row spam.

These routes are server-only API routes (`src/routes/api/**`), consistent with the rule
that server code lives only in API routes and `/(private)/` (architecture.md Rules →
D3). They are exercised by the B25 test suite (`wiki/specs/B25-api-endpoint-tests.md`),
which is the established `vi.mock`-based pattern any new tests here must follow.

Tracking already runs in edge middleware at `src/middleware.ts` (B32,
`wiki/specs/B32-pageview-tracking-edge-middleware.md`). That establishes that an edge
layer exists in front of these routes — relevant to *where* enforcement could live.

> In this page, the keywords MUST, MUST NOT, SHOULD, and MAY are used as defined in
> RFC 2119 — they mark genuine requirements, not emphasis.

### Direction (binding)

Per Dexter (2026-05-24, on the card): rate limiting MUST be implemented with a
**Vercel-native** mechanism. An in-memory `Map` is **explicitly rejected** — on Vercel's
serverless/edge runtime each instance has its own memory, the Map resets on cold start,
and counters are not shared across concurrent instances, so it does not actually limit.

## Options considered

The card lists three Vercel-native candidates. All three keep state outside any single
function instance, which is the property the in-memory Map lacks.

### Option A — Vercel WAF custom rules (rate-limit action)

- **How it enforces**: Edge-enforced at Vercel's network layer, *before* the request
  reaches any function. Rules are configured in project settings (and can be expressed in
  `vercel.json` / committed config), matching by path + method, with a rate-limit action
  (requests per window, keyed on client IP). Excess requests get a 429 (or a challenge)
  at the edge.
- **Cost**: No new npm dependency, no store to provision. **Plan-tier-gated** — WAF
  custom rules / rate-limit rules are a Pro/Enterprise feature; on a Hobby plan they are
  not available. This is the decisive unknown.
- **Where enforcement lives**: Entirely at the edge / project config. No code in the
  route handlers.
- **Testability under Vitest**: **Poor.** There is nothing in-repo to unit-test — the
  behaviour lives in Vercel platform config, not in code a Vitest test can import and
  invoke. We could only assert that a `vercel.json` fragment exists, not that limiting
  works. This conflicts with the project's test-first pipeline, where each requirement
  scenario maps to a runnable test.

### Option B — `@vercel/firewall` `checkRateLimit()`

- **How it enforces**: Programmatic. The route handler calls
  `checkRateLimit(ruleId, { request })` (or similar) which consults Vercel's firewall
  service and returns whether the request is rate-limited. The handler then short-circuits
  with a 429 when blocked. Counter state is held by Vercel's platform, not in function
  memory.
- **Cost**: New dependency (`@vercel/firewall`). The rate-limit *rules* it references are
  still configured in the Vercel firewall, so it inherits the same plan-tier question as
  Option A for the enforcement backend. No separate store to provision.
- **Where enforcement lives**: Per-endpoint, in each route handler — a few lines at the
  top of `POST`.
- **Testability under Vitest**: **Good.** `@vercel/firewall` is an importable module that
  can be mocked with `vi.mock('@vercel/firewall', ...)` exactly like the existing
  `stripe` / `resend` mocks in B25. A test configures `checkRateLimit` to return
  "rate-limited" or "ok" and asserts the handler's 429 vs. normal behaviour.

### Option C — Vercel KV (Upstash Redis) + `@upstash/ratelimit`

- **How it enforces**: Durable sliding-window counters in Upstash Redis (provisioned as a
  Vercel KV store). `new Ratelimit({ redis, limiter: slidingWindow(n, "1 m") })` then
  `await ratelimit.limit(key)` returns `{ success, remaining, reset }`. State is shared
  across all regions and instances — the strongest correctness guarantee of the three.
- **Cost**: Two new dependencies (`@upstash/ratelimit` + `@vercel/kv` / Upstash Redis
  client) **and** a provisioned KV/Redis store plus its connection env vars
  (`KV_REST_API_URL`, `KV_REST_API_TOKEN` or equivalent). Available on all plan tiers
  (Hobby included), within free-tier request quotas. Not plan-tier-gated the way WAF is.
- **Where enforcement lives**: Per-endpoint, in each route handler (or a shared helper).
- **Testability under Vitest**: **Good.** `@upstash/ratelimit` and the KV client are
  importable and mockable with `vi.mock`. A test stubs `ratelimit.limit` to return
  `{ success: false }` / `{ success: true }` and asserts the handler response. No live
  Redis is needed in CI.

### Decision — Option B (`@vercel/firewall` `checkRateLimit()`)

**Decided at the B18 review checkpoint (Dexter, 2026-05-24): Option B —
`@vercel/firewall` `checkRateLimit()`.** This is the chosen mechanism, not a conditional
recommendation. Logged as a standing constraint in `wiki/decisions.md` → D20.

The deciding facts:

- **Paid tier confirmed.** The project is on a **paid Vercel plan**, which unlocks the
  Vercel firewall rate-limit backend that Options A and B both depend on. The plan-tier
  unknown that previously made the WAF-based options unsafe to assume is resolved in their
  favour.
- **No store to provision.** Option B holds counter state in Vercel's firewall platform,
  so — unlike Option C — there is **no KV/Upstash store to provision and no connection env
  vars** (`KV_REST_API_*`) to manage. This is the decisive advantage over the otherwise
  correct Option C now that the tier question is settled.
- **One dependency, unit-testable.** Option B adds a single dependency, `@vercel/firewall`,
  which is an importable module mockable with `vi.mock('@vercel/firewall', ...)` exactly
  like the existing `stripe` / `resend` mocks in B25. A test configures `checkRateLimit`
  to report "blocked" or "allowed" and asserts the handler's 429 vs. normal behaviour, so
  the test-first pipeline is satisfied without a live firewall in CI.
- **Per-endpoint enforcement.** The check lives in each route handler (a few lines at the
  top of `POST`), giving per-route limits (R1–R3) and a clean place to fail open (R6).

**Rejected alternatives:**

- **Option A — Vercel WAF custom rules (edge-only):** rejected on testability. With the
  paid tier the backend is available, but the behaviour lives entirely in Vercel platform
  config with nothing in-repo for a Vitest test to import and invoke — it conflicts with
  the test-first pipeline where each requirement scenario maps to a runnable test. Option B
  uses the same firewall backend while keeping the decision point in testable code.
- **Option C — Vercel KV (Upstash Redis) + `@upstash/ratelimit`:** rejected on
  provisioning overhead. It is correct and tier-independent, but with the paid tier
  confirmed its one unique advantage (tier-independence) no longer matters, while its costs
  (a provisioned store, two dependencies, connection env vars, a per-request Redis
  round-trip) all remain. Option B achieves the same durable cross-instance counting via
  the platform with none of that setup.

The requirements below reference a generic **rate-limit check** ("a successful check / a
blocked check") rather than the `@vercel/firewall` API surface, so the behavioural
contract is stable; the implementer maps the check to `checkRateLimit(...)` per OQ2.

### What Dexter must provision/configure

- **Configure Vercel firewall rate-limit rules** for the three target routes
  (`/api/subscribe` → 10/min, `/api/checkout` → 5/min, `/api/share` → 20/min), keyed on
  client IP, in the Vercel project's firewall settings. These rules are what
  `checkRateLimit` consults; the per-route limits in R1–R3 must match the configured rules.
- **Add `@vercel/firewall`** as a dependency via **pnpm** (architecture.md Rules → D2).
  Adding a dependency is a standing constraint — logged as D20 for the manager to promote
  to a rule when B18 is done.
- **No KV/Upstash store**, and **no `KV_REST_API_*` env vars** — Option B needs neither.

## Requirements

The three target endpoints are `POST /api/subscribe`, `POST /api/checkout`, and
`POST /api/share`. The poll/read share sub-routes (`GET /api/share/[id]`,
`GET /api/share/pending`) are addressed in Out of scope.

### B18-R1: Subscribe is rate-limited per IP

`POST /api/subscribe` MUST be rate-limited to at most **10 requests per minute** per
client IP, returning HTTP 429 once the limit is exceeded.

- Scenario: 11th subscribe request in a window is blocked
  GIVEN the rate-limit check for the subscribe rule reports the request as blocked
  (the 11th request from one IP inside a 60-second window)
  WHEN `POST /api/subscribe` is invoked with an otherwise-valid body `{ email: "user@example.com" }`
  THEN the response status is `429`
  AND `resend.contacts.create` is NOT called.

- Scenario: under-limit subscribe request proceeds normally
  GIVEN the rate-limit check for the subscribe rule reports the request as allowed
  WHEN `POST /api/subscribe` is invoked with body `{ email: "user@example.com" }`
  THEN the response status is `200` with JSON body `{ ok: true }`
  AND `resend.contacts.create` is called once.

### B18-R2: Checkout is rate-limited per IP

`POST /api/checkout` MUST be rate-limited to at most **5 requests per minute** per client
IP, returning HTTP 429 once the limit is exceeded.

- Scenario: 6th checkout request in a window is blocked
  GIVEN the rate-limit check for the checkout rule reports the request as blocked
  WHEN `POST /api/checkout` is invoked with an otherwise-valid body
  `{ product: "test-product" }` and header `x-vercel-ip-country: NL`
  THEN the response status is `429`
  AND `stripe.checkout.sessions.create` is NOT called.

- Scenario: under-limit checkout request proceeds normally
  GIVEN the rate-limit check for the checkout rule reports the request as allowed
  WHEN `POST /api/checkout` is invoked with body `{ product: "test-product" }` and
  header `x-vercel-ip-country: NL`
  THEN `stripe.checkout.sessions.create` is called once
  AND the response status is `200`.

### B18-R3: Share session creation is rate-limited per IP

`POST /api/share` MUST be rate-limited to at most **20 requests per minute** per client
IP, returning HTTP 429 once the limit is exceeded.

(Rationale for 20/min: a legitimate first-time pairing involves a small burst — create
session, possibly retry on QR rescan, plus the page's own poll fan-out — so the share
create limit is set higher than subscribe/checkout. It still caps `shareSessions` row
spam and session-enumeration setup at a level no honest single user reaches.)

- Scenario: over-limit share create is blocked
  GIVEN the rate-limit check for the share rule reports the request as blocked
  WHEN `POST /api/share` is invoked with an otherwise-valid body `{ offer: "a".repeat(50) }`
  THEN the response status is `429`
  AND `db.insert` is NOT called.

- Scenario: under-limit share create proceeds normally
  GIVEN the rate-limit check for the share rule reports the request as allowed
  WHEN `POST /api/share` is invoked with body `{ offer: "a".repeat(50) }`
  THEN `db.insert` is called once
  AND the response status is `200`.

### B18-R4: Limiting is keyed on the Vercel client IP

The rate-limit key for every limited endpoint MUST be derived from the client IP using
the Vercel-provided IP signal (the `x-forwarded-for` header first segment, falling back
to `x-real-ip`), not from any user-supplied body field.

- Scenario: distinct IPs have independent budgets
  GIVEN two requests carry different `x-forwarded-for` IP values
  WHEN each invokes a limited endpoint
  THEN the rate-limit check is performed with a different key per IP (an IP-A request
  being blocked does not cause an IP-B request to be blocked).

- Scenario: missing IP signal does not throw
  GIVEN a request has neither `x-forwarded-for` nor `x-real-ip` headers
  WHEN it invokes a limited endpoint
  THEN the handler still resolves to a normal HTTP response (200/4xx per its own logic)
  and does not throw an unhandled error
  AND a non-empty fallback key (e.g. `'unknown'`) is used for the check.

### B18-R5: 429 response shape on block

When a limited endpoint blocks a request, the response MUST have status `429` and a
`Retry-After` header indicating when the caller may retry.

- Scenario: blocked response carries Retry-After
  GIVEN the rate-limit check reports a request as blocked with a known reset time
  WHEN any limited endpoint blocks it
  THEN the response status is `429`
  AND the response includes a `Retry-After` header whose value is a positive integer
  number of seconds.

### B18-R6: Rate-limit infrastructure failure does not block legitimate traffic

If the rate-limit check itself errors (e.g. the backing store is unreachable), the
limited endpoint SHOULD fail open — proceed with the request rather than returning an
error — so a backend outage does not take down subscribe/checkout/share.

- Scenario: check throws, request proceeds
  GIVEN the rate-limit check throws or rejects (store unreachable)
  WHEN `POST /api/subscribe` is invoked with a valid body
  THEN the handler proceeds with its normal logic (`resend.contacts.create` is called)
  AND the response status is `200`, not `429` or `500`.

## Out of scope

- Rate-limiting the read/poll share sub-routes `GET /api/share/[id]` and
  `GET /api/share/pending`. These enable enumeration in principle, but they require
  knowing an 8-char session id (`[id]`) or a device id (`pending`), and limiting the
  creation path (R3) already caps how many sessions exist to enumerate. A future item may
  add limits here if abuse is observed.
- Rate-limiting webhook routes (`/api/stripe-webhook`, `/api/resend-webhook`) — these are
  signature-verified (B25 AC16–AC17, AC26–AC27); the signature already gates abuse.
- Rate-limiting `GET /api/og` — covered by its own caching/SSRF guards in B14.
- Per-user or per-account limiting — the site has no user accounts (vision.md non-goals).
- A CAPTCHA / challenge flow — 429 is the response, not an interactive challenge.
- Choosing exact window/limit *tuning* values beyond the starting points in R1–R3; these
  are sensible defaults and may be adjusted later without renumbering requirements.
- Distributed/global request budgets beyond per-IP (e.g. a global cap across all IPs).

## Open questions

**OQ1 — RESOLVED at review (2026-05-24): Option B (`@vercel/firewall`), paid tier.**
Dexter confirmed the project is on a **paid Vercel plan** (unlocking the firewall
rate-limit backend) and chose **Option B — `@vercel/firewall` `checkRateLimit()`**. No
KV/Upstash store is provisioned; one dependency (`@vercel/firewall`) is added via pnpm.
Recorded as D20. This was the item's only blocking question — there are no remaining
blockers, and the spec may advance to test-writer.

**OQ2 (non-blocking)** — *`checkRateLimit` call shape and shared-helper placement.* With
Option B chosen, the open detail is narrow: the exact `checkRateLimit(...)` call shape
(rule id argument, how the request/IP is passed, how the result's blocked/allowed and
reset/Retry-After fields are read) and whether the call is wrapped in **one shared helper
in `src/lib/server/`** (consumed by all three routes) or inlined per route. The
requirements are written generically around "a rate-limit check", so this choice does not
affect the contract; the implementer picks the call/placement that matches the
`@vercel/firewall` API. Not blocking.

**OQ3 (non-blocking)** — *Confirm the Vercel client-IP signal in this runtime.* R4 reads
the IP from `x-forwarded-for` / `x-real-ip`. The B32 middleware already relies on
`request.ip` with an `x-forwarded-for` fallback in the edge runtime; these API route
handlers run in the serverless runtime where `x-forwarded-for` is the documented source.
The implementer should confirm the header is populated in the serverless runtime (it is
the same value Vercel uses for `x-vercel-ip-country`, already consumed by checkout). The
fallback in R4 covers the absent case regardless. Not blocking.
