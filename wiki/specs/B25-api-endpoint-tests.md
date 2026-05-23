# B25: Add tests for public API endpoints

## Context

Six of eight API routes under `src/routes/api/` have no automated tests:
`checkout`, `subscribe`, `stripe-webhook`, `resend-webhook`, `og`, and `share`.
These routes handle payments, mailing list subscriptions, and inbound webhooks.
Regressions in any of them are invisible until production.

The `/api/og` route already has thorough coverage in
`src/routes/api/og/og.server.test.ts` (written as part of B14). That file is the
established test pattern for this codebase — new tests follow the same conventions:
co-located `*.test.ts` files, Vitest, `vi.mock` for SDK and DB dependencies,
`vi.resetModules()` in `beforeEach`, and dynamic `import()` of the handler under
test inside each test.

Related pages:
- Item card: `wiki/backlog/doing/B25-api-endpoint-tests.md`
- Architecture: `wiki/architecture.md` (test setup, project structure)
- Codebase reference: `wiki/codebase.md` (API routes table)
- Requirements: R7–R11, R14, R21 in `wiki/requirements.md`
- Features: `wiki/features/catalogue.md`, `wiki/features/mailings.md`, `wiki/features/share.md`

Source files to test:
- `src/routes/api/checkout/+server.ts`
- `src/routes/api/subscribe/+server.ts`
- `src/routes/api/stripe-webhook/+server.ts`
- `src/routes/api/resend-webhook/+server.ts`
- `src/routes/api/og/+server.ts` (existing — gaps only; see below)
- `src/routes/api/share/+server.ts`
- `src/routes/api/share/[id]/+server.ts`
- `src/routes/api/share/pending/+server.ts`

Reference test for pattern: `src/routes/api/og/og.server.test.ts` and
`src/routes/(private)/admin/analytics/page.server.test.ts`.

---

## Acceptance criteria

### Mocks required across all routes

The following mocks must be in place before invoking any handler. Each test file
establishes these at the top level with `vi.mock(...)`:

- **`$lib/server/db`** — mock the `db` object. The mock must expose `insert`,
  `update`, `delete`, and `select` as `vi.fn()`, each returning a chainable object
  that resolves to a configurable result (see the `makeDb` pattern in
  `page.server.test.ts`).
- **`stripe`** (npm package) — mock the `Stripe` constructor. Return an object with:
  - `checkout.sessions.create` as `vi.fn()` → resolves to `{ url: 'https://checkout.stripe.com/fake' }`
  - `webhooks.constructEvent` as `vi.fn()` → can be configured per-test to either
    return a fake event object or throw an error.
- **`resend`** (npm package) — mock the `Resend` constructor. Return an object with:
  - `contacts.create` as `vi.fn()` → resolves to `{ error: null }` by default.
  - `emails.send` as `vi.fn()` → resolves to `{ data: { id: 'email-123' }, error: null }` by default.
- **`$env/static/private`** — mock via `vi.mock('$env/static/private', ...)` returning
  stable placeholder values for all env vars the route imports:
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, `RESEND_FROM`,
  `RESEND_REPLY_TO`, `RESEND_ADMIN_EMAIL`, `RESEND_SEGMENT_ID`,
  `RESEND_WEBHOOK_SECRET`, `SHIPPING_PRICE_NL`, `SHIPPING_PRICE_EU`,
  `SHIPPING_PRICE_WORLD`.
- **`$lib/email/render`** — mock `renderOrderEmail` as `vi.fn()` returning
  `'<html>fake-email</html>'`.
- **`nanoid`** — mock the `nanoid` export as `vi.fn()` returning `'test1234'` in
  share route tests.

Each test file uses `vi.resetModules()` in `beforeEach` and re-imports the handler
under test with dynamic `import()`.

---

### Route: POST /api/checkout

Test file: `src/routes/api/checkout/server.test.ts`

The handler is invoked by building a `Request` object and calling `POST({ request, url })`.
The `x-vercel-ip-country` header controls region detection. `productModules` is an
`import.meta.glob` that cannot be mocked directly — the accepted approach is to mock
the product loader at the module level so that a known product slug resolves to a
fixture object, and an unknown slug resolves to `undefined`.

**AC1** — Missing `product` field in request body: a POST with body `{}` returns HTTP 400.
The response body text contains "Missing product" (case-insensitive match acceptable).

**AC2** — Unknown product slug: a POST with body `{ product: "nonexistent-product" }`
(where the mocked product loader returns `undefined` for that slug) returns HTTP 400.
The response body contains "Not a valid product".

**AC3** — Valid product, missing region (country header absent or empty string):
a POST with body `{ product: "test-product" }` and no `x-vercel-ip-country` header
(or an empty string) returns HTTP 400. The response body contains "Missing region".
The Stripe `checkout.sessions.create` mock must not have been called.

**AC4** — Valid product, EU region (NL): a POST with body `{ product: "test-product" }`,
`x-vercel-ip-country: NL`, and a mocked product fixture where `priceIncl = 2695` and
`priceExcl = 2227`, calls `stripe.checkout.sessions.create` with
`unit_amount: 2695` and `tax_behavior: "inclusive"` in the `price_data` block.
The response is HTTP 200 with JSON body `{ url: "https://checkout.stripe.com/fake" }`.

**AC5** — Valid product, EU region (non-NL): a POST with `x-vercel-ip-country: DE`
uses `priceIncl` as `unit_amount` and `tax_behavior: "inclusive"`.

**AC6** — Valid product, non-EU region (World): a POST with `x-vercel-ip-country: US`
calls `stripe.checkout.sessions.create` with `unit_amount: 2227` (priceExcl) and
`tax_behavior: "exclusive"`. The response is HTTP 200.

**AC7** — `isPreorder` metadata: a POST for a product whose `status` is `"coming-soon"`
results in `stripe.checkout.sessions.create` being called with
`metadata.isPreorder: "true"`. A product whose `status` is `"available"` results in
`metadata.isPreorder: "false"`.

**AC8** — Shipping option: the `shipping_options[0].shipping_rate_data.tax_behavior`
matches the region's EU status (`"inclusive"` for EU, `"exclusive"` for non-EU).

Product fixture used in tests:
```ts
{
  id: 'test-product',
  stripeProduct: 'prod_fake123',
  priceIncl: 2695,
  priceExcl: 2227,
  status: 'available',
}
```

---

### Route: POST /api/subscribe

Test file: `src/routes/api/subscribe/server.test.ts`

The handler is invoked directly as `POST({ request })`.

**AC9** — Invalid email: a POST with body `{ email: "not-an-email" }` returns HTTP 400.
The response body contains "Invalid input". `resend.contacts.create` must not be called.

**AC10** — Email address field absent: a POST with body `{}` returns HTTP 400.
`resend.contacts.create` must not be called.

**AC11** — Valid email, no firstName: a POST with body `{ email: "user@example.com" }`
returns HTTP 200 with JSON body `{ ok: true }`. `resend.contacts.create` is called
once with `{ email: "user@example.com", unsubscribed: false }` (firstName absent or
`undefined`).

**AC12** — Valid email with firstName: a POST with body
`{ email: "user@example.com", firstName: "Alice" }` returns HTTP 200 with
`{ ok: true }`. `resend.contacts.create` is called with `firstName: "Alice"`.

**AC13** — firstName too long (> 255 chars): a POST with body
`{ email: "user@example.com", firstName: "A".repeat(256) }` returns HTTP 400.

**AC14** — Resend API error: configure the `resend.contacts.create` mock to return
`{ error: { name: "validation_error", message: "bad" } }`. A POST with a valid email
returns HTTP 500. The response body contains "Failed to subscribe".

**AC15** — `RESEND_SEGMENT_ID` env var set: when the env mock includes a non-empty
`RESEND_SEGMENT_ID`, `resend.contacts.create` is called with a `segments` array
containing `{ id: <RESEND_SEGMENT_ID value> }`.

---

### Route: POST /api/stripe-webhook

Test file: `src/routes/api/stripe-webhook/server.test.ts`

The handler reads the raw request body as text, then calls
`stripe.webhooks.constructEvent(body, sig, secret)`. Tests must supply a raw-text
body and control what `constructEvent` returns or throws.

**AC16** — Missing `stripe-signature` header: a POST with no `Stripe-Signature` header
returns HTTP 400. The response body contains "Missing stripe-signature header".
`stripe.webhooks.constructEvent` must not be called.

**AC17** — Invalid signature: configure `stripe.webhooks.constructEvent` to throw
`new Error("No signatures found")`. A POST with any `Stripe-Signature` header value
returns HTTP 400. The response body contains "Invalid webhook signature".

**AC18** — `checkout.session.completed`, payment already paid: POST a body where
`stripe.webhooks.constructEvent` returns an event object:
```ts
{
  type: 'checkout.session.completed',
  data: {
    object: {
      id: 'cs_test_123',
      payment_status: 'paid',
      metadata: { productId: 'test-product', isPreorder: 'false' },
      customer_details: { email: 'buyer@example.com', name: 'Alice' },
      amount_total: 2695,
      currency: 'eur',
      collected_information: { shipping_details: null },
    },
  },
}
```
The response is HTTP 200. `db.insert` is called once with values including:
`stripeSessionId: 'cs_test_123'`, `productId: 'test-product'`, `status: 'paid'`,
`isPreorder: false`.

**AC19** — `checkout.session.completed`, async payment (unpaid): POST with
`payment_status: 'unpaid'`. `db.insert` is called with `status: 'pending'`.

**AC20** — `checkout.session.completed` triggers confirmation email: using the event
from AC18 (email present), `resend.emails.send` is called once with
`to: 'buyer@example.com'` and `subject: 'Order received - DEXTERLABS'`.
`renderOrderEmail` is called with `{ productId: 'test-product', amountTotal: 2695, ... }`.

**AC21** — `checkout.session.completed`, no customer email: POST an event where
`customer_details.email` is `null`. `db.insert` is called (the order row is written).
`resend.emails.send` is NOT called.

**AC22** — `checkout.session.completed`, email send succeeds and returns an ID:
configure `resend.emails.send` to return `{ data: { id: 'email-abc' }, error: null }`.
After the insert, `db.update` is called with `{ resendEmailId: 'email-abc' }` and a
where clause matching `stripeSessionId: 'cs_test_123'`.

**AC23** — `checkout.session.async_payment_succeeded`: POST an event of type
`checkout.session.async_payment_succeeded` where `data.object.id` is `'cs_async_1'`.
Response is HTTP 200. `db.update` is called with `{ status: 'paid' }`.

**AC24** — `checkout.session.async_payment_failed`: POST an event of type
`checkout.session.async_payment_failed`. `db.update` is called with
`{ status: 'failed' }`.

**AC25** — Unknown event type: POST an event of type `payment_intent.created`.
Response is HTTP 200. Neither `db.insert` nor `db.update` is called (the switch
falls through without side effects).

---

### Route: POST /api/resend-webhook

Test file: `src/routes/api/resend-webhook/server.test.ts`

The handler verifies a Svix HMAC-SHA256 signature inline (no svix npm package). The
signing secret is base64-encoded and may be prefixed with `whsec_`. Tests must either:
(a) generate a real signature using the same algorithm (preferred — it exercises the
actual crypto path), or (b) mock `crypto.subtle` to control the verification result.

The preferred approach for AC26–AC27 is to compute a valid Svix signature in the test
using `crypto.subtle` with a known `RESEND_WEBHOOK_SECRET`, then pass or corrupt it
to prove accept/reject behaviour. The `RESEND_WEBHOOK_SECRET` mock value must be a
valid base64-encoded 32-byte string (e.g. a stable test fixture).

**AC26** — Missing Svix headers: a POST with no `svix-id`, `svix-timestamp`, or
`svix-signature` headers returns HTTP 401 with body text "Unauthorized".
`db.insert` must not be called.

**AC27** — Invalid signature: a POST with correct `svix-id` and `svix-timestamp`
headers but a wrong `svix-signature` value (e.g. `v1,invalidsignature==`) returns
HTTP 401. `db.insert` must not be called.

**AC28** — Valid signature, `email.opened` event, single recipient: POST a body:
```json
{
  "type": "email.opened",
  "data": { "email_id": "em_abc123", "to": "reader@example.com", "broadcast_id": "bc_xyz" }
}
```
with a correctly computed Svix signature. Response is HTTP 200 with body "OK".
`db.insert` is called once with values:
`{ resendEmailId: 'em_abc123', broadcastId: 'bc_xyz', recipientEmail: 'reader@example.com' }`.

**AC29** — Valid signature, `email.opened`, `to` is an array: POST a body where
`data.to` is `["a@example.com", "b@example.com"]`. `db.insert` is called with
`recipientEmail: 'a@example.com'` (the first element).

**AC30** — Valid signature, `email.opened`, no `broadcast_id`: POST a body where
`data.broadcast_id` is absent. `db.insert` is called with `broadcastId: null`.

**AC31** — Valid signature, unknown event type (`email.delivered`): POST a body with
`type: "email.delivered"`. Response is HTTP 200. `db.insert` must not be called
(the handler only acts on `email.opened`).

**AC32** — `onConflictDoNothing` semantics: the `db.insert` call for `emailOpens` must
chain `.onConflictDoNothing()`. (Assert the mock chain is called with this method to
prevent duplicate rows on re-delivery.)

---

### Route: GET /api/og

Test file: `src/routes/api/og/og.server.test.ts` (existing)

This route has comprehensive coverage under B14 (AC1–AC13 in the existing test file).
**Do not duplicate those tests.** The existing file covers: SSRF rejection, relative
path accepted, absent param, webp→jpg replacement, title/subtitle/cta truncation,
AbortSignal timeout, and no-regression happy-path cases.

**AC33** — (Gap) The existing test suite does not assert the `cache-control` response
header. Add one test: a valid request (no query params) returns a response with
`cache-control: public, immutable, no-transform, max-age=31536000`.

**AC34** — (Gap) The existing test suite does not assert the `X-Robots-Tag` header.
Add one test: any valid request returns `X-Robots-Tag: noindex`.

---

### Route: POST /api/share (create session)

Test file: `src/routes/api/share/server.test.ts`

**AC35** — Missing `offer` field: a POST with body `{}` returns HTTP 400.

**AC36** — `offer` too short (< 10 chars): a POST with body `{ offer: "short" }`
returns HTTP 400. `db.insert` must not be called.

**AC37** — Valid minimal body: a POST with body `{ offer: "a".repeat(50) }` returns
HTTP 200 with JSON body `{ id: "test1234" }` (using the mocked `nanoid`).
`db.insert` is called once with `{ id: "test1234", offer: "a".repeat(50) }`.

**AC38** — `hostDeviceId` + `targetDeviceId` present: a POST with both device IDs
triggers `db.delete` with an `and(eq(...hostDeviceId...), eq(...targetDeviceId...))`
predicate to clean up any existing pairing before inserting the new session.
The final `db.insert` still succeeds and the response is `{ id: "test1234" }`.

**AC39** — Stale session cleanup: `db.delete` is called with a time-based condition
(`lt(shareSessions.createdAt, fiveMinutesAgo)`) on every POST, regardless of whether
device IDs are present.

---

### Route: DELETE /api/share (remove sessions for a device)

Same test file as POST (`src/routes/api/share/server.test.ts`).

**AC40** — Missing `hostDeviceId`: a DELETE with body `{}` returns HTTP 400.

**AC41** — Valid `hostDeviceId`: a DELETE with body `{ hostDeviceId: "device-abc-def-12345" }`
returns HTTP 200 with `{ ok: true }`. `db.delete` is called with an `eq(shareSessions.hostDeviceId, "device-abc-def-12345")` predicate.

---

### Route: GET /api/share/[id] (poll session)

Test file: `src/routes/api/share/[id]/server.test.ts`

The `params.id` is passed directly. The mock DB is configured to return a row or empty
array from the `db.select` chain.

**AC42** — Unknown session ID: configure `db.select` to return `[]`. A GET with
`params.id: 'unknown1'` returns HTTP 404.

**AC43** — Known session ID: configure `db.select` to return a session row with
`{ id: 'sess1234', offer: 'offer-data', hostName: 'Alice', hostDeviceId: 'hdev-12345',
answer: null, peerName: null, guestDeviceId: null, approved: false, denied: false }`.
A GET returns HTTP 200 with a JSON body matching those fields (id omitted — the
handler does not expose it).

---

### Route: PUT /api/share/[id] (submit answer)

Same test file: `src/routes/api/share/[id]/server.test.ts`

**AC44** — Unknown session: `db.select` returns `[]`. A PUT with a valid body returns
HTTP 404.

**AC45** — Invalid body (missing `answer`): with a known session, a PUT with body `{}`
returns HTTP 400.

**AC46** — `answer` too short: a PUT with `{ answer: "short" }` returns HTTP 400.

**AC47** — Session directed to a different device: configure the session row with
`targetDeviceId: 'other-device-1234'`. A PUT with `{ answer: "a".repeat(50), deviceId: "my-device-56789" }`
returns HTTP 403.

**AC48** — Session already approved: configure the session with `approved: true`.
A PUT with a valid body returns HTTP 409 with message containing "already connected".

**AC49** — Session has a pending unanswered answer (busy): configure the session with
`answer: "some-answer"`, `approved: false`, `denied: false`. A PUT with a new valid
body returns HTTP 409 with message containing "awaiting approval".

**AC50** — Valid answer submission: configure a session with `answer: null`, `approved: false`,
no `targetDeviceId`. A PUT with `{ answer: "a".repeat(50), peerName: "Bob" }`
returns HTTP 200 with `{ ok: true }`. `db.update` is called with
`{ answer: "a".repeat(50), peerName: "Bob", denied: false }`.

---

### Route: PATCH /api/share/[id] (approve/deny)

Same test file: `src/routes/api/share/[id]/server.test.ts`

**AC51** — Approve: a PATCH with body `{ approved: true }` on a known session returns
HTTP 200. `db.update` is called with `{ approved: true }`.

**AC52** — Deny: a PATCH with body `{ denied: true }` returns HTTP 200.
`db.update` is called with `{ denied: true }`.

**AC53** — Both approved and denied in one PATCH: a PATCH with `{ approved: true, denied: true }`
returns HTTP 400 (Zod refine rejects mutually exclusive flags).

**AC54** — Offer update: a PATCH with `{ offer: "new-offer-data-here" }` returns
HTTP 200. `db.update` is called with `{ offer: "new-offer-data-here", answer: null, approved: false, denied: false }`.

---

### Route: GET /api/share/pending

Test file: `src/routes/api/share/pending/server.test.ts`

**AC55** — Missing `for` query param: a GET with no `for` param returns HTTP 400.

**AC56** — `for` too short (< 10 chars): a GET with `?for=abc` returns HTTP 400.

**AC57** — No sessions in DB: configure all `db.select` chains to return `[]`.
A GET with `?for=device-abc-def-12345` returns HTTP 200 with
`{ invite: null, hosting: null, nearby: [] }`.

**AC58** — Directed invite present: configure the first `db.select` chain to return a
row `{ id: 'sess1', hostName: 'Alice', hostDeviceId: 'host-dev-12345' }` matching
the `forDevice` as `targetDeviceId`. The response includes
`invite: { id: 'sess1', hostName: 'Alice', hostDeviceId: 'host-dev-12345' }`.

**AC59** — Nearby filter excludes own sessions: configure `nearby` results to include
a row where `hostDeviceId` equals the `forDevice` value. The response `nearby` array
must not contain that row (filtered out in the handler's `json` call).

---

## Out of scope

- Testing the WebRTC signaling protocol end-to-end (that is an integration concern covered by `share.integration.test.ts`).
- Testing the satori / resvg / sharp rendering pipeline in `/api/og` — those are fully mocked; pixel-level output is not asserted.
- Load or performance testing of any route.
- Testing the admin-send flow (`/admin/mailings/[slug]/` POST) — that is a `+page.server.ts` action, not an API route.
- Testing `resend.emails.send` for the admin notification email (AC20 covers the customer email; the admin notification is a best-effort fire-and-forget with no structural guarantee).
- The `PATCH /api/share/[id]` `offer` update clearing the `guestDeviceId` field — the current implementation does not clear it; this spec does not require it to.
- Asserting exact Drizzle query predicates beyond what is expressible via mock call inspection — the mock chain approach captures `insert`/`update`/`delete` calls; deep predicate assertion is out of scope.

---

## Open questions

**OQ1 (non-blocking)** — The `checkout` handler loads products via `import.meta.glob`,
which cannot be intercepted with `vi.mock` in the standard way. The recommended
approach is to wrap the product-loading logic in a separate module (e.g.
`src/lib/server/products.ts`) that can be mocked. Alternatively, the test file can
use `vi.mock('/content/products/test-product.md', ...)` with a virtual module. The
test-writer should confirm which approach Vitest's module resolver supports before
committing to one. This is not blocking — either approach is a valid implementation
decision; if the virtual-module approach fails, the module-extraction refactor is
small enough to bundle with this item.

**OQ2 (non-blocking)** — The resend-webhook Svix signature verification uses
`crypto.subtle` directly (no npm package). Generating a real valid signature in tests
requires calling `crypto.subtle.importKey` + `crypto.subtle.sign` in test setup.
Node 20 (`globalThis.crypto`) supports this. The test-writer should confirm
`globalThis.crypto.subtle` is available in the Vitest environment (`node` or
`happy-dom`) before choosing between real-signature generation vs. mocking
`globalThis.crypto.subtle`. Both approaches satisfy the acceptance criteria.

**OQ3 (non-blocking)** — AC38 and AC39 both assert `db.delete` calls. The handler
makes up to two `db.delete` calls (one for stale sessions, one for the device-pair
cleanup). The mock must be able to distinguish the two calls (e.g. by
`mockImplementation` call index or separate `vi.fn()` per call). The test-writer
should confirm the mock chain design handles sequential `db.delete` calls correctly.
