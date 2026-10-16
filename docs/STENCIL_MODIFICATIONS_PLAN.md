# Stencil aperture modifications — staged implementation plan

Date: 17 October 2026. Status: Stages 1–3 authorised by Andy on 17 October 2026 and implemented/verified in separate feature commits. Stage 0 reference prerequisites are complete. Stages 4–8 authorised by Andy on 17 October 2026, with separate feature commits. Current handover: all authorised Stages4–8 implemented and verified in separate commits. This extends the implemented M16 foundation without reopening or declaring completion of historical milestone gates.

## Purpose and observable outcome

Modify existing solder-paste openings individually or in reviewed batches using numerical sizing, directional shapes, segmented patterns and reusable recipes. Review physical geometry and manufacturing indicators before an atomic application; adjust, disable, undo, save/reopen and export the same canonical result. Later stages apply explicit package rules with complete assignment reports.

The complete scope includes fixed and percentage sizing; independent width/height; rectangle, circle, rounded rectangle and obround replacement; home plate/homebase, inverted home plate/crown, V homebase and U shapes; split/rounded variants; window panes; custom library patterns; selection and matching scopes; orientation; persisted editable operations; recipes; component/package rules; geometry/release checks; interactive and portable reports. Physical step thickness and wall taper are recorded as manufacturing information with explicit modelling limits.

## Existing foundations and gaps

Repository inspection on 17 October establishes these starting points. Existing documentation/test receipts are historical evidence, not fresh verification of this plan.

| Capability | Current foundation | Remaining work |
| --- | --- | --- |
| Offset and percentage resize | M16 offset, world-X/Y retained dimensions and isotropic area reduction | Local aperture axes, target dimensions, shared flash operation model and adjustment |
| Window panes | M16 world-axis clipped grids, inset/web/coverage solver | Rotated local grids, independent X/Y webs, rounded cells, flash recipes |
| Manufacturing/release checks | Configurable web/span/area/corner/blank checks and uniform-thickness area/perimeter/volume | Integrated before/after feedback, references, aspect metrics, reports and recipe linkage |
| Custom shapes | Gerber/DXF/SVG library, immutable revisions and anchors | Unified modification entry point and parameterised recipes |
| Target selection | Resolved item selection/matching and definition-scoped D03 overrides | Unified reviewed target list, occurrence-specific directional settings |
| Source fidelity | Ordered D03 replay with origin/transform snapshots | Reuse for parameterised modifications; retain existing refusals |
| Persistence | Self-contained projects and portable library backups | Versioned editable stencil recipes, migrations and dependencies |
| Package knowledge | Optional source attributes and geometry matching | Explicit assignments, reviewed recognition, rule precedence and reporting |

Relevant files: `apps/web/artwork/stencil.ts`, `stencil-checks.ts`, `stencil-release.ts`, `stencil-profiles.ts`, `replacement.ts`, `operations.ts`, `history.ts`; `apps/web/library/{model,dcodes,matching,repository,codec}.ts`; `apps/web/viewer/{StencilPanel,StencilChecksPanel,StencilReleasePanel}.tsx`; `apps/web/project/{schema,state,codec}.ts`; replacement/project/library Worker adapters; `packages/geometry` and existing exporters. Confirm exact integration points before editing; avoid a second parallel editing engine.

## Architectural and safety contracts

- Canonical material represents openings, with holes excluded. Immutable world-mm, Y-up resolved geometry remains authoritative for preview, Gerber, SVG, DXF and PDF. Parser stays independent and unchanged unless a separately justified parser task is required.
- Distinguish source D03 flashes from connected resolved items. One flash may overlap others or contain disconnected pieces; replacing one resolved item is not equivalent to substituting one source operand.
- Source mode substitutes chosen D03 operands in their original ordered sequence and resolves the complete result. Definition identity is layer-local and distinguishes reassigned D-codes. Changing one occurrence never implicitly changes every use of its aperture.
- Preserve current explicit refusals for unsupported draw/block substitution, negative-image replay, missing provenance and incompatible prior material edits. Explain alternatives; never guess source ownership or silently use bounding-box replacement.
- Flash recipes operate in aperture-local mm about a documented anchor; inherit mirror, rotation, scale and recorded repeat/image placement exactly once. Resolved-item mode requires explicit axes/anchor. A symmetric shape cannot establish component-facing direction.
- Separate retained linear percentages, removed area percentage, target area/coverage and fixed edge offsets. A 10% reduction of each dimension leaves 81% area. Fixed physical world-mm inset must remain fixed after inherited scale; local offsets are labelled separately and converted explicitly.
- Keep exact lines/arcs where possible. Report grid and approximation budgets; do not enlarge approximate geometry beyond its supported error budget. Invalid, empty, self-intersecting, over-budget or unsupported results fail before publication.
- Cancellation, stale layer/selection/settings/library revision guards, bounded Workers and atomic history apply to every batch. Analysis never modifies artwork. Incomplete matching/checks never appear as a clean pass.
- Recipes embed their parameters, immutable dependencies and base/target identities in projects. A reopened project works without browser-local library data. Unknown required capabilities refuse safely; old projects remain readable.
- Use compact CSS Modules and existing tokens at 1200 × 640 minimum; preserve keyboard access, independent scrolling, fixed actions and draft protection. File inputs and Blob downloads only.

## Stage 0 — contracts and independent reference design

- [x] Map existing operation replay, D-code chains, stencil settings and project capabilities; specify how source replay and resolved edits compose or invalidate one another.
- [x] Define versioned recipe/target/orientation/result types and explicit parameter order: source → sizing → shape → segmentation → placement. Preview lists that order; target-area solving measures the final clipped result, or refuses unattainable targets.
- [x] Define each named shape with dimensioned diagrams and vertex/arc equations. Commercial names vary: label the precise geometry, especially home plate versus crown/V variants. Define rounding and splitting order and minimum dimensions.
- [x] Prepare independent synthetic references in a new fixture namespace, without production imports or changes to approved goldens. Record mathematics, unrelated-tool checks, provenance, reviewer/date and hashes before geometry implementation.
- [x] Cover rotated/reflected/scaled and inch-derived flashes, off-centre anchors, repeated occurrences, D-code reassignment, overlapping dark/clear order, holes, disconnected patterns, collapse and invalid inputs.

Acceptance: approved reference manifest and documented contracts exist. Rectangle 4 × 2 inset 0.25 → 3.5 × 1.5, area 5.25; 10% linear reductions → 6.48 mm²; 10% area reduction → 7.2 mm². Rounded rectangle area is WH − (4 − π)r² and perimeter is 2(W + H) − 8r + 2πr. Independently specify the exact home/crown/U polygon quantities after selecting their equations. No production-generated expectation establishes truth.

## Stage 1 — unified targets and editable operation infrastructure

- [x] Add one modification entry point with explicit Source flashes / Resolved openings modes, target count and eligibility reasons.
- [x] Support selected flash, selected group and matching flashes on the active layer. Definition matching and geometry matching remain visibly distinct; reuse existing exact-definition and complete-boundary matching services.
- [x] Present paginated candidate review, include/exclude controls and unsupported counts; freeze reviewed targets for preview/application. Rebind on source changes only through a fresh review.
- [x] Create named editable stencil operations supporting adjust, enable/disable, undo/redo and deterministic ordered recomputation. Define dependencies when later resolved edits prevent replay.
- [x] Add capability-gated self-contained project persistence and old-project compatibility now, rather than deferring it until after all geometry work.

Acceptance: altering one of two overlapping flashes changes only that operand; later clear/dark operations still apply in order. Atomic batch undo restores both artwork and recipes. Save/reopen/adjust works in an empty library environment; cancelled/stale jobs cannot publish.

## Stage 2 — complete sizing and basic shape replacement

- [x] Reuse existing fixed inset/outset, independent retained dimensions and area reduction. Add explicit target width/height and local-axis versus world-axis controls.
- [x] Add rectangle, circle, rounded rectangle and obround generators with numerical dimensions, corner radius, anchor and rotation. Preserve holes through sizing; shape replacement explicitly previews any removed original holes.
- [x] Integrate custom immutable library shape replacement into the same target/preview/operation workflow, retaining original-scale default and explicit fit/scaling choices.
- [x] Define enlargement, unequal dimensions and corner-radius constraints; reject invalid combinations instead of silently clamping.

Acceptance: independent area/bounds/perimeter, local/world-axis, reflection and mm/in references pass. Original/replacement overlays and topology warnings agree with actual exports. Existing M16 sizing behaviour remains compatible.

## Stage 3 — directional home plate, crown, V and U patterns

- [x] Implement the Stage 0 shape equations with nose/shoulder/notch/depth parameters in mm or clearly defined percentages. Include split and rounded variants where geometrically valid.
- [x] Expose rotation, flip and component-facing end. For two-pad groups provide face-in/face-out preview using an explicitly reviewed pair axis; allow per-target override.
- [x] Support U/MELF patterns and V homebase as separately documented presets; retain a custom-library escape hatch for other shapes.
- [x] Include area/volume change, missing orientation and topology in preview. Do not claim the shape guarantees prevention of solder balls, tombstoning or bridging.

Acceptance: frozen polygon/arc references pass at 0°, 90° and an arbitrary angle, under reflection and scale. Paired pads face correctly inward/outward; symmetric or ambiguous targets require explicit direction. Degenerate notch/round/split combinations refuse safely.

## Stage 4 — advanced segmentation and coverage

- [x] Extend existing pane generation with aperture-local rotation, independent horizontal/vertical web widths, edge margins and rounded cells.
- [x] Clip against actual opening material including holes/concavity; report actual resulting window count, minimum spans/webs and total coverage.
- [x] Support row/column and target-coverage modes. Solve actual final clipped/rounded area within bounded iterations and report achieved value/tolerance; reject unattainable requests.
- [x] Offer explicit original-opening or assigned copper-pad coverage references. Copper references require deliberate layer/target pairing and verified physical alignment; absent reference is labelled unavailable.

Acceptance: retain the existing six-window 40 mm² reference; add rotated/rounded/asymmetric-web and hole cases. Clipping cannot create paste in excluded holes. Coverage never silently uses a bounding box or substitutes copper area for original paste area.

## Stage 5 — integrated manufacturing feedback and profiles

- [x] Reuse existing checks/release analysis for before/after area, perimeter including hole walls, nominal volume, area ratio, minimum web/gap, opening span and corner/blank findings.
- [x] Add aspect ratio only with a documented width definition. For supported regular shapes use the defined width/thickness; label arbitrary shapes unsupported where a defensible width is unavailable.
- [x] Show foil thickness and editable profile thresholds beside results; preserve uncertainty, unverified approximation and incomplete/skipped classifications.
- [x] Persist an immutable analysis-profile snapshot with the recipe/project; browser-local profile updates cannot silently alter saved operations. Show actual geometry revision used by a report.
- [x] Add measured-result comparison against optional copper references and source openings, with explicit denominator labels.

Acceptance: A/(P × t) and A × t agree with independent square/circle/owned-hole references and inverse-thickness checks. Volume is labelled nominal, without transfer-efficiency prediction. Threshold defaults such as 0.66 are editable guidance, not manufacturing certification.

## Stage 6 — reusable recipes and portable libraries

- [x] Save named/noted/tagged parameterised recipes alongside existing fixed-shape library entries; pin required custom shape revisions and analysis profiles.
- [x] Support duplicate/edit/search, explicit recipe assignment, and user-defined customer/package-family presets. Start with documented examples rather than universal automatic production rules.
- [x] Extend transactional IndexedDB storage, schema, backup/restore, checksum validation and dependency handling with migration tests and resource limits.
- [x] Preserve existing libraries; opening/restoring unsupported required recipe capabilities fails before any overwrite. Restoring new revisions does not mutate already-applied operations.

Acceptance: full/selected backup round trips retain required dependencies; restore into an empty origin and apply works. Corruption, quota, blocked upgrades, cancellation and stale-generation conflicts preserve the previous library. Project replay needs no live library lookup.

## Stage 7 — component/package assignments and rule application

- [x] Consume available component attributes without assuming they exist. Provide manual grouping, package identity, body/pair axis and orientation assignment for plain Gerber.
- [x] Reuse geometry matching for package candidates; show confidence/evidence and require review of ambiguous orientation or overlapping assignments. No inferred component identity becomes fact silently.
- [x] Add rules by explicitly assigned component/package family, source aperture definition and geometry pattern. Define deterministic precedence: per-occurrence override → component assignment → package rule → definition/geometry rule; ties at the same priority are conflicts.
- [x] Add a batch dry-run showing assignments, overrides, conflicts, unassigned/ineligible targets and expected geometry changes. Apply only the reviewed accepted set in one transaction.
- [x] Preserve assignments, rule versions and placement overrides in project files. Optional ODB++/IPC-2581/BOM/pick-and-place readers require separate format plans; they are not prerequisites for manual or existing-attribute rules.

Acceptance: equivalent pads sharing one D-code can receive different explicit package recipes. Missing metadata and ambiguous matches remain visible; conflicts cannot silently select a rule. Cancelled/incomplete searches cannot be reported as fully assigned.

## Stage 8 — interactive reports and production handover

- [x] Add sortable/filterable paginated target and assignment reports with click-to-select/fit, shape parameters, before/after metrics, pitch/clearance findings, thresholds, uncertainty and missing assignments.
- [x] Add CSV and PDF report downloads, reusing existing PDF infrastructure where suitable. Reports identify units, source/project/geometry revision, recipe/profile versions and incomplete/skipped scope; snapshot report rows before download.
- [x] Export modified canonical artwork through existing Gerber/SVG/DXF/PDF and per-layer ZIP flows. Keep report export separate from artwork PDF export and prevent cross-layer accidental union.
- [x] Record optional step-region thickness and wall-taper manufacturing notes. Uniform-thickness analysis remains explicit; any regional-volume or tapered-wall calculation requires a separately validated model. Do not imply 2D Gerber/DXF contours encode those physical features.
- [x] Publish concise usage/limits documentation, update coverage honestly and record integrated production evidence and independent downloaded-output readbacks.

Acceptance: report selections correspond to the reported geometry snapshot; stale reports are labelled invalid. Independent readers verify dimensions, area, topology and units of representative actual downloads. Original source apertures/metadata are not promised on resolved Gerber export. No laser toolpath, coating performance, mechanical-strength or process-yield certification is claimed.

## Verification and checkpoint policy

Implement Stage 0 first, then Stages 1–4 in order. Stage 5 builds on Stage 2 and is integrated before recipes; Stage 6 precedes Stage 7; Stage 8 completes the reviewed workflow. Each buildable feature receives its own master checkpoint after relevant checks; split large stages into coherent feature commits rather than one large stage commit. One writing agent, one checkout, no branches/worktrees, remote commands or pushes.

For each geometry feature: approve independent references first; run the smallest relevant geometry/Worker/UI/project regressions, root TypeScript and affected build/lint checks. Use unrelated Python/ezdxf and SVG raster/readback checks on representative generated output. Add tests protecting non-obvious semantics, not tests mirroring generators.

Existing focused starting suites: `tests/unit/stencil-preparation.test.ts`, `stencil-panel.test.ts`, `stencil-worker.test.ts`, plus applicable library D-code, replacement, history and project tests discovered at implementation. New suites should follow repository naming and isolate the new contracts. Never advertise future test filenames as existing commands.

Typical applicable commands: `pnpm exec vitest run <affected-test-files>`; `pnpm exec tsc -p tsconfig.json --noEmit`; `pnpm --filter @gerber-studio/web build`; scoped `pnpm exec biome check <changed-code>`; `pnpm check:styles`; `pnpm check:browser-apis`. Build affected packages before tests when their entry points require it. Run independent reference scripts written for this feature with `.venv/Scripts/python.exe`.

Before every implementation commit run root `pnpm format`, `pnpm format:check`, `.venv/Scripts/python.exe -m ruff format .` and its `--check` counterpart. Review the complete staged/unstaged diff relative to HEAD; preserve unrelated work and stop on failed required checks. Documentation-only planning does not require tests/build/browser checks.

Use the in-app browser under standing local milestone authorisation for meaningful integrated interaction checks at 1200 × 640: selected occurrence versus all matching, facing direction, pane preview, apply/adjust/toggle/undo, rule conflicts, missing metadata, save/reopen and actual downloads. Do not routinely repeat browser checks per small edit. Verify multi-layer physical alignment where targeting/export changes affect it. Full historical suites are needed only for broad impact, a concrete regression concern or a formal completion gate.

## Research basis and evidence limits

Published vendor material establishes workflow precedents; it does not provide numerical reference truth or imply every current product edition has identical capabilities.

- [PentaLogix stencil tutorial](https://downloads.pentalogix.com/Documents/Stencil_Apertures.pdf): historical parameterised homebase, orientation, rounding/split and saved-pattern workflows.
- [CAMMaster release notes](https://downloads.pentalogix.com/Documents/CAMMasterReleaseNotes.pdf): stencil shape menu and pad/stencil comparison checks.
- [WISE VisualCAM Stencils](https://wssi.com/visualcam-stencils): libraries, reduction/shape tools, component rules and interactive reports.
- [FAB 3000 aperture documentation](https://support.numericalinnovations.com/support/discussions/topics/14000019510): aperture selection/remapping, sizing and thickness-based stencil metrics.
- [CircuitCAM variants](https://www.circuitcam.com/variants) and [LPKF workflow](https://www.lpkfusa.com/products-technologies/electronics-manufacturing/products/lpkf-stencillaser-p-6060): systematic modification, package libraries/recognition and customer templates.
- [Indium shape examples](https://www.indium.com/blog/new-stencilcoach-add-in-to-calculate-apertures-to-minimize-solder-balling/) and [design guidelines](https://documents.indium.com/qdynamo/download.php?docid=645): home plate, crown/U examples and process-dependent reduction/release guidance.
- [TI QFN/SON application report](https://e2e.ti.com/cfs-file/__key/communityserver-discussions-components-files/14/slua271a.pdf): thermal-pad segmentation and package-specific coverage guidance; do not generalise its numbers to every package.

These links were researched in the preceding advice turn. Re-check relevant primary documentation before freezing a geometry preset or making a current commercial-product comparison. Validate algorithms independently; do not copy proprietary code/assets or treat a marketing claim as a standard.

## Progress, decisions and next action

- 17 October 2026: planning requested; current repository is clean on master, ahead of origin by 14 commits. M16 and library foundations inspected; no implementation, fixture approval, new tests or browser checks performed.
- Decision: extend existing canonical geometry, D03 replay, library and project contracts. Do not rebuild completed M16 features or conflate source flashes with connected material.
- Decision: retain documented replay refusals; broader negative-image/block/source-edit support is a separate correctness task rather than an implicit prerequisite.
- Historical planning decision: implementation was not inferred from the original planning request. Andy subsequently authorised Stages 1–3, now implemented in separate master commits; Stages 4–8 remain pending. No milestone tag is allocated.
- Next executable action after this authorised scope: user use/review. Stage 4 remains planned and is not part of the Stages 1–3 authorisation.

17 October Stage 1 checkpoint: unified source/resolved target review, pagination/include/exclude, immutable editable operations, source-order replay and capability-gated projects implemented. Independent review corrected two arithmetic expressions before fixture approval; five unrelated DXF references pass AUDIT. Focused 51 distinct tests pass across scoped runs; types/build/policy/format checks recorded in PROGRESS. Initial test-only selection-ID/type assumptions and a UTF-8 write error were corrected; final reruns supersede failures. Next: Stage 2 local sizing and numerical/custom shapes.

17 October Stage 2 checkpoint: local/world axes, target dimensions, exact basic shapes and embedded custom-library patterns implemented. Four new mathematical cases plus the numerical-shape UI case pass with the Stage 1/project regressions (38 distinct); eight unrelated mm/in DXF area/perimeter/unit/closure/AUDIT readbacks pass. Root types/build and scoped lint/policy/formatter gates pass. Initial UI test omitted required approximation acknowledgement; corrected and rerun. Next: directional patterns and paired orientation.

17 October Stage 3 checkpoint: home/crown/V/U, mm/percentage parameters, exact convex/concave fillets, split gaps, rotation/flip, reviewed paired directions and per-target overrides implemented. Four rounded references approved using independent turning-angle maths and unrelated offset-line intersections. PASS64 final focused geometry/Worker/UI/project/tool-context/library cases, root types/build, scoped lint/policies and whole-project formatter gates recorded in PROGRESS. Independent evidence: 32 production DXF readbacks, eight SVG physical-frame/Inkscape comparisons and actual native 14.2 mm²/four-loop DXF/project downloads. Native1200×640 apply/adjust/toggle/undo/redo/round/split/save/reopen works. Late source-budget/stale-adjustment/topology-warning guards have final focused checks rather than a repeat of the full native flow. Stages 4–8 remain pending.

17 October Stage 4: advanced local grids, independent webs/margins, exact rounded cells, homothetic actual-area solver and explicit reviewed copper snapshots implemented. PASS52 focused cases and six unrelated mm/in DXF readbacks. Root types/build/policy/format checks precede separate feature commit. Initial bounds assertion used exact float equality; corrected to analytical tolerance. Native integrated review follows later stages. Next: integrated manufacturing profile/report snapshots.

17 October Stage5: before/after physical metrics, supported regular aspect ratios, bounded manufacturing checks, explicit uncertainty/skips and immutable profile snapshots implemented. PASS44 focused analysis/UI/project/release cases; previous grid suite remains passing. Root types/build/policy/formatter pairs precede feature commit. Initial status-selector assertion was updated for the additional local-profile status region. Next: parameterised library recipes and portable migration/capabilities.

17 October Stage6: immutable parameterised library templates, embedded custom/profile dependencies, customer/family search, explicit copy/use, selected/full portable backups and capability-gated project pins implemented. IndexedDB v2 preserves v1 records and rejects old writers; migration/blocked-upgrade and existing quota/cancel/stale tests pass. PASS61 distinct focused cases plus root types/build/policy/format checks. Next: component/package rules and atomic batch dry-run.

17 October Stage7: explicit manual/supplied-.C component assignments, package labels, reviewed world axes/directions, complete-search geometry candidates and deterministic occurrence/component/package/definition-or-geometry rules implemented. Equal-priority/overlap conflicts remain excluded. A reviewed accepted set previews/applies as one persisted, adjustable, toggleable history operation. Limits:500 targets,64 rules,2000 cells; no new metadata readers or identity inference. PASS47 distinct scoped rule/Worker/UI/project/operation cases, root types/build/policy/format gates. Next: portable interactive reports and production handover.

17 October Stage8: sortable/filterable/paginated immutable target/assignment reports, fit/highlight, all-row UTF-8 CSV and measured/paginated PDF downloads, explicit geometry/profile/rule revisions and full-layer uncertainty/findings/skips implemented. Empty/unassigned dry-runs remain reportable off-thread. Step-region/wall-taper notes persist with explicit uniform-foil limits. PASS80 distinct focused cases; production webpack/types/policy/formatter checks and independent script/native readbacks recorded in PROGRESS and tests/e2e/stencil-stages-4-8-browser-evidence.json. All authorised stages complete; next: user use/review. Historical tags/gates unchanged.
