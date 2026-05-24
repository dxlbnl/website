---
id: B28
title: Validate content frontmatter against Zod schemas (incl. NoteKind)
type: feature
priority: medium
flags: [review]
created: 2026-05-21
---

## Description

Frontmatter is validated ad-hoc today: `tags.test.ts` checks tag vocabulary across notes, but nothing checks `kind` or other fields, and `src/lib/types.ts:25` types `kind?: string` so the compiler accepts invalid values. A note with `kind: PROJECT_LOG` (underscore, wrong) passes silently.

**Re-scoped (Dexter, 2026-05-24): validate all content frontmatter against Zod schemas instead of ad-hoc string checks.** `zod@^4.4.3` is already a dependency. Define one schema per content type (Note, Product, Project, Mailing, Legal, Invoice) with `kind` as `z.enum(NOTE_KINDS)` and tags constrained to the controlled vocabulary. A vitest test globs every content file and validates it against the matching schema — subsuming the current tag-vocabulary test and adding kind + full-field validation.

**Enforcement: test-suite only (Dexter's choice).** No git hook — CI (B26) runs `pnpm test` on every push and the Vercel build gate runs it on deploy, so invalid frontmatter already cannot reach `main` or production.

Still in scope (the three original concrete fixes):
1. `kind` is type-safe — either `kind?: NoteKind` in `types.ts`, or (spec-writer to weigh) `NoteFrontmatter` derived from the schema via `z.infer`.
2. Kind values validated against `NOTE_KINDS` for every note (the schema does this).
3. The `'LOG'` badge fallback in `notes/+page.svelte` / `notes/[slug]/+page.svelte` — `'LOG'` is not in `NOTE_KINDS`; change it to a valid value or drop the badge when `kind` is absent.

## Notes

- `zod@^4.4.3` already installed — no new dependency.
- `NOTE_KINDS` exported from `src/lib/content/tags.ts`; valid kinds: `BUILD`, `HARDWARE`, `TALK`, `PROJECT-LOG`, `OPEN-SOURCE`.
- Frontmatter TS interfaces in `src/lib/types.ts`: `NoteFrontmatter`, `ProductFrontmatter`, `ProjectFrontmatter`, `MailingFrontmatter`, `LegalFrontmatter`, `InvoiceFrontmatter`.
- Open design questions for the spec-writer (→ B28 review checkpoint): (a) derive types via `z.infer` vs. keep interfaces + parallel schemas; (b) where schemas live (e.g. `src/lib/content/schemas.ts`); (c) extend `tags.test.ts` or replace with a broader `frontmatter.test.ts`.
- Existing `tags.test.ts` already globs note content — reuse that glob pattern.
- Flagged `review`: introduces a content-validation layer and may reshape the widely-imported `types.ts`.
