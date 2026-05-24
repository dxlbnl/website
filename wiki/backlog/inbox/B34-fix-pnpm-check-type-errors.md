---
id: B34
title: Fix pre-existing pnpm check type errors in B16 and share test files
type: chore
priority: medium
flags: []
created: 2026-05-24
---

## Description
`pnpm check` reports 3 type errors on `main`, all in test files, all pre-existing (surfaced during the B4 audit but unrelated to it). Because CI runs `pnpm typecheck` as a gate, `main` is currently red on type-checking even though `pnpm test` passes 262/262. Fix the type errors so the typecheck gate is green again.

## Notes
- Locations (from the B4 implementer/reviewer findings):
  - `src/routes/(private)/admin/analytics/page.server.b16.test.ts` — mock typing error (1).
  - `src/routes/api/share/[id]/server.test.ts` — string-vs-null type errors (2).
- These are type-only test-file issues; the tests themselves pass. No runtime/behavior change expected — fix the types/mocks, keep the 262 tests green.
- Verify with `pnpm check` (0 errors) and `pnpm test` (still green). Chore track: implementer → reviewer, no spec.
