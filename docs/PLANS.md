# Codex milestone ExecPlan convention

## Planned selection and matching feature

[Geometry selection and pattern matching](SELECTION_AND_MATCHING_PLAN.md) is a future ExecPlan for marquee/Shift/Ctrl selection and geometry matching at arbitrary rotation. It is PLANNED only, with no implementation milestone assigned. It stops before pad modification and does not replace M09 or change completed milestone status.

Each `docs/milestones/Mxx.md` is a **living execution plan**, not merely a task list. It must remain usable after a new Codex session with no memory of earlier prompts.

## Required sections

1. Purpose and observable outcome.
2. Scope and relevant architecture/files.
3. Prerequisites and approved reference fixture IDs.
4. Step-by-step implementation tasks with completion checkboxes.
5. Verification commands and objective acceptance criteria.
6. Progress, with timestamps for completed steps.
7. Surprises and discoveries, with evidence.
8. Decision log and rationale.
9. Outcomes, outstanding limitations and next executable action.

Update the ExecPlan whenever implementation changes course or at the end of each session. Do not replace a detailed outcome with generic 'done' or omit unresolved problems. Maintain independent fixture provenance alongside the execution plan. For parser tasks check `docs/PARSER_LIBRARY.md`; for drag/drop, multi-file import or layer tasks check `docs/IMPORT_AND_LAYERS.md`. Record separate package-compatibility and multi-layer alignment test evidence.

A milestone may only be marked completed when its listed applicable tests are **actually run and passing**, the coverage register is accurate, and the milestone Git completion process succeeds. `SKIPPED` and `NOT_IMPLEMENTED` are not `PASS`.

## Git implementation

The repository has **one checkout and one writing agent**. Only normal milestone branches are allowed; **Git worktrees are prohibited**. Allow checkpoint commits on the active milestone branch, but preserve separate checkpoint commits on `main` at successful completion (Andy’s standing instruction, 2026-10-11). Preserve current work on failure.

Do not automatically continue into the next milestone if the previous milestone acceptance gates have failed. When gates pass, Codex may create the next normal milestone branch and continue from its ExecPlan, unless the user has requested a review stop.
