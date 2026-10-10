# Gerber Studio, Codex-ready planning package (v1.3)

This folder contains an **updated implementation plan**, not a functioning Gerber converter. The parser is specified as a separately reusable TypeScript library. Basic multi-Gerber drag-and-drop, aligned layers and file-picker fallback are requirements of the initial working vertical slice (M01), not deferred until ZIP support. It is designed to be copied into a new Git project and executed incrementally by Codex.

**No Git worktrees.** **CSS Modules only, with shared CSS variables; no Tailwind CSS.** One ordinary working directory, normal milestone branches and a single modifying agent. Each verified milestone becomes one squash commit on `main`, with an annotated `milestone/Mxx` tag. Reference fixtures are independently generated, reviewed and hashed before approval.

## Start

1. Copy this directory's files into the intended repository.
2. Initialise `git` and make a clean initial commit on `main`.
3. Open Codex in that repository and use the prompt below.
4. The planned `pnpm milestone:*` commands are **not yet implemented**. M00 creates them and tests them in a disposable repository.

## Codex starting prompt

    Read AGENTS.md, docs/IMPLEMENTATION_PLAN.md, docs/PROGRESS.md,
    docs/PLANS.md, docs/PARSER_LIBRARY.md, docs/IMPORT_AND_LAYERS.md,
    docs/REFERENCE_FIXTURES.md and the M00 ExecPlan.
    Execute M00 in this single working directory. Do not create or
    use Git worktrees and do not run parallel writing agents. Establish
    independently verified known-good reference fixtures before
    implementing geometry or exporters. Scaffold the reusable parser
    package, and deliver multi-file drag-and-drop/aligned layers in M01.
    Add tests and update progress
    notes throughout. Verify acceptance criteria and create one clean
    milestone commit and annotated tag when complete. Never push.
    Continue sequentially only when the previous milestone passed.

Read `docs/IMPLEMENTATION_PLAN.md` for design and milestone requirements; `docs/REFERENCE_FIXTURES.md` for independently approved expected geometry; `docs/TESTING.md` for test gates and `docs/milestones/` for runnable execution plans.

The example Gerber inputs in `tests/fixtures/gerber` (including the mixed-unit, aligned two-layer package A001) are mathematical **seed drafts**, not yet approved release goldens. M00 requires independent tool cross-checking and manifest approval before using them as trusted oracles.
