# Codex milestone ExecPlan convention

## Stencil aperture modifications — Stages 1–3 implemented

[Staged stencil modification plan](STENCIL_MODIFICATIONS_PLAN.md) extends existing M16 and aperture-library features with reviewed flash targeting, editable sizing/shape recipes, directional home/crown/U patterns, advanced segmentation, integrated checks, portable recipes, package rules and reports. Requested and authorised 17 October 2026; Stages 1–3 are implemented with scoped independent/native verification and separate master commits. Stages 4–8 remain planned. M16 historical status is unchanged.

## DXF simplification

[DXF simplification plan](DXF_SIMPLIFICATION_PLAN.md) records the 16 October investigation and proposed feature checkpoints: bounded nested-block expansion, static linework export, explicit duplicate-edge cleanup and separate material interpretation. Implemented in separate master checkpoints on 16 October 2026; approved synthetic references, focused checks and native production verification establish the documented bounded scope. [User guide](DXF_SIMPLIFICATION.md). Existing strict DXF/SVG admission and M16 status remain unchanged.

## Browser-local aperture library

[Aperture library plan](APERTURE_LIBRARY_PLAN.md) is implemented in separate feature commits: browser-local Gerber/DXF/SVG entries, names/notes/search, backup/restore, selection replacement, geometry rules and D-code flash overrides/rules. [User guide](APERTURE_LIBRARY.md) records workflows and limits; the plan/progress/receipt distinguish passing scoped verification from the unavailable exact-minimum viewport and unrun Firefox checks. Next: user use/review.

## Stencil preparation

[M16](milestones/M16.md) is the active authorised plan: aperture resizing, window panes, manufacturability and thickness/release analysis, four separate master commits. [Stencil guide](STENCIL_PREPARATION.md) records physical contracts and limits.

## Precision drawing and arrays

[M15](milestones/M15.md) is the active authorised plan: native precision primitives, compact drawing toolbar, Ortho/polar increments, numerical dimensions, saved editable shapes and rectangular/polar arrays. Separate feature checkpoints on master; [drawing guide](DRAWING.md) records material and editing contracts.

## Vector interchange follow-up

The authorised 14 October follow-up is implemented as separate master features: current-artwork Gerber export, SVG layer/replacement import and Gerber replacement import. [Vector interchange](VECTOR_INTERCHANGE.md) records physical/source-format contracts, independent evidence and explicit limitations; [M14](milestones/M14.md) and [progress](PROGRESS.md) record scoped verification without changing historical milestone tags. Clipboard integration remains advice only.

## Local project files

[M14](milestones/M14.md) implements compressed local save/open, File menu commands and project drop routing, authorised on 2026-10-14. [Project format](PROJECT_FILES.md) documents durable state, version/capability admission, extension preservation and resource limits. Undo/caches are excluded; canonical geometry and editable replacement bases remain authoritative. Scope verification is recorded separately from formal milestone-helper completion/tagging.

## Vector PDF export

[M13](milestones/M13.md) adds direct pdf-lib vector export, physical page/scale/appearance settings, main and layer-manager downloads, cancellable Workers and individual/grouped PDF ZIPs. Andy authorised all advised options and separate feature checkpoints on 2026-10-13. M12 is complete; M09 remains deferred. Preserve separate master commits and existing milestone tags.

## Active stencil modification feature

[M12](milestones/M12.md) implements uploaded DXF stencil replacements, alignment, matching-set placement, preview and reversible operations, authorised on 2026-10-13. M09 remains deferred. Save each feature/checkpoint separately on master.

## Planned selection and matching feature

[Geometry selection and pattern matching](SELECTION_AND_MATCHING_PLAN.md) is assigned to [M10](milestones/M10.md), independently of the deferred M09 release scope. It covers marquee/Shift/Ctrl selection and geometry matching at arbitrary rotation and stops before pad modification.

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

The repository has **one checkout and one writing agent**, always working directly on `master`. **Do not create or switch branches; Git worktrees are prohibited.** Save and preserve separate checkpoint commits on `master`. Preserve current work on failure. Andy's instruction of 2026-10-12 supersedes historical milestone branch and integration instructions throughout the docs; historical receipts remain evidence of past actions only.

Do not automatically continue into the next milestone if the previous milestone acceptance gates have failed. When gates pass, Codex may continue from the next ExecPlan on `master`, unless the user has requested a review stop. Milestone helpers enforce `master` and never create/switch branches or merge an integration branch.
