---
id: B18
title: Add rate limiting to public API endpoints
type: feature
priority: medium
flags: [review]
created: 2026-05-21
spec: wiki/specs/B18-api-rate-limiting.md
---

## Description

`/api/subscribe`, `/api/checkout`, and `/api/share` have no rate limiting. This allows:
- Subscribe: spam Resend with fake emails at no cost to the attacker
- Checkout: generate unlimited Stripe checkout sessions (Stripe charges per session)
- Share: enumerate all active sessions

Per-IP sliding window (e.g. ~10 req/min for subscribe, ~5/min for checkout) keyed on the Vercel client IP would cover the main abuse vectors.

**Direction (Dexter, 2026-05-24): implement with Vercel-native rate limiting — not an in-memory Map** (an in-memory Map is per-instance and resets on every cold start, so it does not actually rate-limit on serverless/edge). The spec-writer must enumerate the Vercel-native mechanisms and recommend one; the manager presents at the B18 review checkpoint before any code.

## Notes

- Candidate Vercel-native mechanisms for the spec to compare:
  - **Vercel WAF custom rules** with a rate-limit action — edge-enforced, configured in project settings/`vercel.json`, no code or package; may be plan-tier-gated.
  - **`@vercel/firewall`** `checkRateLimit()` — programmatic, callable from route handlers; new dependency.
  - **Vercel KV (Upstash Redis) + `@upstash/ratelimit`** — durable sliding window shared across regions; new dependency + KV store provisioning.
- None of `@vercel/firewall`, `@vercel/kv`, `@upstash/ratelimit` are currently installed (verified 2026-05-24).
- Tracking already runs in edge `middleware.ts` (B32); consider whether enforcement belongs there vs per-endpoint.
- An in-memory Map with TTL was the original sketch — explicitly rejected per the direction above.
