# Cross-posts — 008 Vibin Workflow

---

## LinkedIn

I kept running into the same failure mode with LLM agents on real projects. Not bad code. Undocumented assumptions accumulating across sessions. One agent makes a call, the next inherits it without knowing, and a few sessions later you're somewhere you didn't plan.

My fix was a `wiki/` directory in the repo. Every agent reads it before doing anything. Spec before tests. Tests before implementation. Work items are markdown files moved between lanes with `git mv`. When code and wiki disagree, the wiki wins.

Agents also do better work when there's a maintained wiki to read from. Early in a project they guess. A few research docs in, they stop.

Full writeup: https://www.dexterlabs.nl/notes/008-vibin-workflow/
Open source: https://github.com/dxlbnl/vibin

---

## Reddit — r/webdev

**Title:** I built a wiki-driven agent pipeline to keep LLM agents coherent across multi-session projects

**Body:**

I've been running LLM agents on my own SvelteKit site for a few months. Single-step tasks work fine. The problem shows up when you chain them: one agent makes a reasonable call, the next session inherits it without knowing, and by session four the project has drifted somewhere you didn't plan.

My fix was a `wiki/` directory in the repo. Every agent reads it before writing anything. A `PreToolUse` hook enforces this. The wiki contains the vision, requirements, architecture notes, a backlog (markdown files in `wiki/backlog/<lane>/`, moved with `git mv`), spec pages, research findings, and a decision log.

The pipeline runs by work type:

- Feature/bug: spec-writer → test-writer → implementer → reviewer
- Research: researcher writes findings to `wiki/research/<topic>.md`, reviewer confirms
- Chore: implementer → reviewer, no spec needed

Test-first is load-bearing. When the implementer has a failing test to satisfy, it can't hallucinate its way to "done." That binary is harder to fudge past than "does this look right."

The part I didn't expect: agents do better work when there's a maintained wiki to read from. By the middle of a project there's a `wiki/research/` directory with confirmed findings about the specific codebase and library versions. The agents read from that instead of guessing from training data.

Full writeup: https://www.dexterlabs.nl/notes/008-vibin-workflow/
Open source (MIT): https://github.com/dxlbnl/vibin

---

## HN

**Title:** Vibin: wiki-driven, spec-first pipeline for multi-agent LLM projects

**URL:** https://www.dexterlabs.nl/notes/008-vibin-workflow/
