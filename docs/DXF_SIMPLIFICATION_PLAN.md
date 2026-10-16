# DXF simplification — implementation plan

**State:** IMPLEMENTED AND VERIFIED, 16 October 2026. Separate feature checkpoints are committed on master. This is a scoped follow-up, not a replacement for M16 or a claim of general DXF support.

## Purpose and observable outcome

Open an ASCII DXF containing supported nested blocks/arrays, inspect its expanded linework, and download a simplified DXF containing ordinary model-space entities. Preserve physical units, placement and analytic circles/arcs. Offer explicit boundary choices without silently changing separate closed shapes into one shape or interpreting circles as holes.

Flatten stored block instances into static geometry; associative editing is outside scope. Material admission remains an explicit separate operation.

## Repository findings at investigation start

- `apps/web/artwork/dxf.ts`: `readDxf` reads HEADER units and ENTITIES, ignores BLOCKS, limits input to 1 MB and 2,000 top-level entities. `resolveDxf` admits CIRCLE and closed zero-width LWPOLYLINE, rejects touching/crossing boundaries and assigns material/hole polarity by nesting. INSERT fails explicitly.
- `apps/web/artwork/svg.ts` also calls `resolveDxf`. Preserve its strict validation and existing semantics; changing this function globally could change SVG imports.
- `apps/web/workers/replacement.ts` separates read and confirmed unit/layer import. `apps/web/artwork/ReplacementPanel.tsx` and `apps/web/library/LibraryPanel.tsx` share these jobs. Saved replacement recipes retain source text/settings for adjustment.
- `packages/exporter-dxf/src/index.ts` exports canonical filled material/contours as R2013 (AC1027), with mm/in options. It cannot preserve touching independent CAD shapes through the canonical material model. Do not route lossless linework simplification through material union/nesting.
- `apps/web/app/page.tsx` and `apps/web/viewer/MenuBar.tsx` own the existing workspace/export entry points. Use a compact File-menu action and dedicated dialog, CSS Modules and existing download conventions.
- Existing tests include `tests/unit/stencil-dxf.test.ts`, replacement/Worker/library/project tests and exporter readback scripts. Existing analytical S001 references and approved Gerber fixtures stay unchanged.

## Independent reference design

Use public synthetic drawings with analytically specified block base points, transforms, repetition, units and touching boundaries. Validate source syntax and expected world coordinates with unrelated ezdxf before implementation; record approval, tool version and hashes. Existing approved Gerber fixtures remain unchanged.

## Architecture and contracts

Introduce a UI-free DXF drawing representation separate from GeometryDocument. Proposed modules under `apps/web/artwork/dxf/`: document/tag reading, block expansion, linework cleanup, material admission and simplified writing. Keep `apps/web/artwork/dxf.ts` as the compatibility facade for current callers. No Gerber parser dependency changes or new package dependency are expected.

Represent supported LINE, ARC, CIRCLE and LWPOLYLINE entities, stable source handles/block paths, effective layer and world-mm coordinates. Preserve closure, bulges and direction. Raw block references remain separate from expanded geometry until units/settings are confirmed. Authoritative expanded drawing data powers both the linework preview and simplified writer; optional material admission produces immutable GeometryDocument for existing previews/exports.

Expansion must compose insertion translation, rotation, uniform scaling/reflection and block base-point offsets in documented order. Implement DXF layer-0 inheritance explicitly. Support ordinary INSERT and bounded row/column INSERT repetition. Resolve only reachable blocks, detect cycles/missing definitions, and reject external references, unresolved dynamic/proxy geometry and unsupported transforms. Non-uniform scaling, tilted coordinate systems and non-zero Z fail in the first release rather than turning circles into incorrect circles. Preserve supported appearance or issue explicit loss diagnostics; do not silently discard width, visibility or attributes.

Associative metadata may be omitted from a newly authored static output only after all referenced drawable geometry is expanded successfully. Do not claim to evaluate missing/stale associative results; refuse unresolved cases and document that stored geometry is the input authority. Unselected source layers may be excluded only through visible user choices.

Retain the initial 1 MB source limit. Proposed additional limits: block depth 32, 2,000 block definitions, 10,000 expanded entities, 50,000 vertices, 1,000,000 expansion/cleanup work steps and 8 MB output. Validate these with synthetic cases before freezing them. Count generated work, not just source entities; overflow is a recoverable explicit failure. Run heavy work in a cancellable Worker, discard stale replies, and publish/download only complete validated results.

## Boundary and material choices

Default **Preserve closed shapes**: flatten only. Retain shared edges and source placement.

Optional **Unique cutting edges**: split closed paths into analytic edges and remove exact coincident copies within the same effective layer. Explain that rectangles are no longer separate closed polylines. Do not bridge gaps, snap nearby geometry, deduplicate across layers or merge partial overlaps in the first release. If later introduced, tolerance-based cleanup needs separate evidence and user-visible dimensional effects.

Optional **Outside perimeter**: explicitly select the rectangle group, union its closed areas and export its exterior, preserving circles as separate linework. Never select all closed entities and assume their intended roles; nested circles must not disappear into the union. Defer this option until the basic flatten/unique-edge checkpoints pass.

Material import separately offers existing **Nested boundaries** semantics, and explicit **Selected shapes are openings** using the existing bounded union resolver. Provide entity-type/source selection as well as layers so the user can choose only circles. Keep the current strict nested mode unchanged. Persist any new material-import interpretation and selected-source identifiers needed by replacement adjustment; legacy recipes retain nested semantics. New required semantics need project capability admission and self-contained library snapshots. The standalone simplify dialog is session-local; project persistence of CAD linework is outside the first release.

## Feature checkpoints

- [x] 1. Reference design: independently generated nested/rotated/reflected/base-offset and mm/in cases; repeated INSERT, effective layers, malformed/cyclic/oversized cases; touching grid and hole/opening interpretation truth. Approve hashes/evidence before implementing geometry.
- [x] 2. Reader and bounded expansion: extract shared tags/document model, preserve facade, implement reachable block expansion and diagnostics. Verify exact transformed centres/radii/arc direction, counts and unchanged old strict imports.
- [x] 3. Static DXF writer: new linework serializer beside the existing material writer; reuse validated document/handle/layer conventions where practical. Start with the already supported R2013 release, no blocks or associative objects. Independent readback/AUDIT must recover matching primitives, units and bounds. An older release is a separate compatibility option requiring evidence, not merely a header substitution.
- [x] 4. Simplify UI/Worker: File → Simplify DXF, ordinary file input, explicit units/layers, entity-type/source selection, linework preview/counts/diagnostics, default flatten, cancellable processing and Blob download. No workspace mutation before explicit material import. Review compact 1200 × 640 desktop behaviour using authorised in-app checks.
- [x] 5. Exact duplicate-edge cleanup: preview removed copies and resulting open linework, analytic direction-independent keys and layer policy; preserve default closed-shape output. Prove 16 → 12 synthetic grid segments, idempotence and no deletion of near-but-distinct geometry.
- [x] 6. Material integration: wire explicit nested/openings choices into replacement and library; test holes, touching rectangles, circle-only openings, adjustment, saved-project capability/round-trip, library capture and cancellation. Update user guidance and honest coverage.
- [x] 7. Optional selected-group outside perimeter: separate feature after the above, with independent union/topology and mixed-role selection evidence. Optional follow-up.

Each completed feature gets a coherent separately verified master commit, with required root pnpm/Python formatting before committing. No branch/worktree, remote operation or historical-tag changes.

## Verification and completion criteria

For each checkpoint run the smallest relevant Vitest cases, root TypeScript and affected lint/policy checks. Existing baseline command: `pnpm exec vitest run tests/unit/stencil-dxf.test.ts --maxWorkers=1`. Add targeted block/simplification/writer/Worker/UI tests as implemented. Include SVG admission regressions because it shares the facade, and replacement/library/project cases when their contracts change. Run a production build when Worker/UI integration is ready, rather than at every small edit.

Independent Python/ezdxf scripts must not import production code. Check synthetic reference truth against actual downloaded output: primitive counts/coordinates, mm/in scaling, closure/bulges, layer inheritance, circle radii, bounds and zero AUDIT errors/fixes. Compare geometry, not serializer bytes. Test cancellation, stale results, cycle/expansion budgets, missing blocks, unsupported selected entities and non-uniform/3D refusal. Native UI checks use the in-app browser and standard inputs/downloads; no external filesystem handles. A receiving CAD application's acceptance remains unverified until actually tested.

## Progress, decisions and next action

16 October 2026: inspected clean master checkout, recent checkpoints/tags, project plans, M16, coverage/reference/import/styling contracts, importer, consumers, Worker, exporter and focused tests. No application code, dependencies or approved fixtures changed. Tests/build/browser checks skipped for this planning-only change.

Decision: medium-sized scoped feature, not a small importer patch. The existing material model cannot represent arbitrary independent coincident CAD linework without changing semantics. Preserve that boundary and reuse the material engine only after an explicit interpretation choice.

Next executable action: user use/review through File → Import / simplify DXF. Existing M16 status remains unchanged.

Checkpoint 2: independent synthetic hashes/transforms and strict boundary regressions pass (8 tests); root types pass. Recursive expansion supports reachable blocks, layer-0 inheritance and bounded repeated INSERTs, with explicit cycle/3D/non-uniform refusals. Next: static linework output.

Static linework checkpoint: shared R2013 document ownership/layer writer preserves independent primitives; explicit exact-edge cleanup splits paths and removes coincident copies only. Five focused linework/exporter cases and four unrelated mm/in/default/unique readback/AUDIT combinations pass; root types pass. Initial module-extension and floating-point test assumptions corrected. Next: Worker/dialog integration.

Dialog checkpoint: File-menu import/simplify workflow, confirmed units/layers/types/individual entities, shared linework preview and Blob download, optional exact cutting-edge cleanup and explicit new-layer material import. Dedicated cancellable jobs invalidate stale previews. Ten focused block/strict/dialog cases pass; types, style and browser-API policy pass. Native production review follows final integration.

Material integration: replacement/library entity-type and nesting/openings choices retained through adjustment and self-contained snapshots. Project schema/capability admission validates durable choices; legacy absent settings keep nesting. Forty-seven scoped project/SVG/library/replacement cases pass across runs (including corrected order-independent disconnected contour comparison); root types pass. Guide: DXF_SIMPLIFICATION.md. Native production integration follows.

Outside-perimeter checkpoint: opt-in per-layer union of selected closed straight polylines, retaining independent circles/lines/arcs and displaying shared-grid precision. Curved/open polyline refusal is explicit. Seven focused linework/dialog cases and six unrelated mm/in/preserve/unique/perimeter readback/AUDIT combinations pass; root types pass. Source-entity selection is paged in groups of100. Next: final production/native verification.

## Final verification and handover — 16 October 2026

All seven scoped checkpoints are implemented. PASS: 69 integrated focused tests plus one additional late-Worker cancellation regression (70 distinct), root TypeScript, workspace package builds, final production build, lint/style/browser-API policy and root pnpm/Python formatter/check pairs. Six independent synthetic output combinations cover mm/in with preserved shapes, unique edges and exterior reduction, with clean ezdxf AUDIT and analytic physical truth.

Final native production review at actual 1200 × 640 verifies nested-block load, static preview/download, exact-edge cleanup, outside perimeter, selected positive-opening material import and automatic bounds fitting. Native project save/reopen retains four circles, area π, bounds (0.5,0.5)–(4.5,5.5), zero holes. Actual downloaded DXFs pass unrelated geometry/AUDIT checks; Python separately checks project ZIP/JSON, asset SHA-256 and analytical circle truth. Warning/error logs are empty. Evidence and source hashes: tests/e2e/dxf-simplification-browser-evidence.json. Screenshots: artifacts/ui/dxf-simplification.png and artifacts/ui/dxf-import.png. Independent scrolling keeps title/actions visible at the minimum desktop size.

Initial module-extension, unit-round-trip floating-point and disconnected contour-order assumptions were corrected. A native project-picker locator timeout was resolved with the actual native input action. Importer comments now describe source-unit stored-block expansion rather than boundary-only reading; the viewer command comment includes camera fitting because the external import API now fits physical bounds. No mandatory scoped check remains failed or unrun. Firefox, general dynamic-object interpretation, arbitrary receiving-CAD acceptance and full historical milestone gates were not claimed. Next: user use/review; no implementation blocker.

Commands executed: `pnpm build:packages`; `pnpm exec tsc -p tsconfig.json --noEmit`; `pnpm --filter @gerber-studio/web build`; `pnpm lint`; `pnpm exec tsx scripts/check-dxf-simplification.ts`; `.venv/Scripts/python.exe scripts/reference/dxf_simplification.py`; independent native readback with `scripts/reference/check_dxf_simplification.py`; `pnpm format` / `pnpm format:check`; `.venv/Scripts/python.exe -m ruff format .` / `--check`; `git diff HEAD --check`.

Integrated test command: `pnpm exec vitest run tests/unit/dxf-blocks.test.ts tests/unit/dxf-linework.test.ts tests/unit/dxf-simplify-dialog.test.ts tests/unit/stencil-dxf.test.ts tests/unit/stencil-svg.test.ts tests/unit/stencil-flows.test.ts tests/unit/aperture-library-panel.test.ts tests/unit/project.test.ts tests/unit/stencil-worker.test.ts tests/unit/dxf.test.ts --maxWorkers=1` (69 PASS). Additional cancellation command: `pnpm exec vitest run tests/unit/dxf-simplify-dialog.test.ts -t 'late Worker' --maxWorkers=1` (1 PASS; other cases deliberately filtered). Native evidence uses the final local production build; temporary browser/server checks are finished.

## Drop/import follow-up — 16 October 2026

Corrected the web entry workflow: shared picker/workspace/layers/canvas routes open a single DXF as review; mixed DXF batches fail before publication. Dialog accepts a replacement drop. Known units produce a provisional static preview; missing units retain explicit manual confirmation. A labelled circle-only opening action avoids unintentionally importing construction outlines. Nested-boundary errors remain explicit and now give recovery choices. The existing routing comment was updated because DXF review is separate from appending artwork or replacing projects.

PASS42 cases: `pnpm exec vitest run tests/unit/dxf-simplify-dialog.test.ts tests/unit/browser-flows.test.ts --maxWorkers=1`; additional missing-units regression PASS1 with `-t 'no physical units'`. Root TypeScript, production web build, scoped Biome, style/browser-API policy and both root formatter/check pairs pass. Native common picker, provisional preview, download and explicit circle import pass; actual synthetic download independently passes `scripts/reference/check_dxf_simplification.py`. Existing geometry references/algorithms are unchanged. Receipt: tests/e2e/dxf-drop-browser-evidence.json. Effective native viewport1280×720; requested1200×640 override was ineffective. DOM handlers cover external drop routes, not OS-native file dragging. No Firefox/full historical gate claim. Next: user retry; no scoped implementation blocker.

## DXF material admission and persistent failures - 16 October 2026

The workspace primary material action now merges independent touching/overlapping outer boundaries after resolving each strict nesting tree, preserving internal holes and islands. Ambiguous nested contacts/ownership fail explicitly; strict library/replacement admission is unchanged. A default-on workspace checkbox exposes this choice. Errors in read, preview, material admission, dropped-file validation and download requests remain in a fixed, accessible alert with the failed operation and technical reason. Import failures preserve the previous linework preview and download; workspace refusal cannot silently return.

Independent synthetic reference: approved tiled 6 x 8 mm plate with four radius0.5 mm holes, area48-pi, one component/four holes. PASS54 focused geometry/dialog/import-flow cases, root TypeScript, production build and scoped Biome. Native production primary import, strict refusal persistence, retained download and merge/retry recovery pass; synthetic inspector agrees with reference topology/area and exposes Boolean approximation tolerance. Screenshots: artifacts/ui/dxf-material-error.png and dxf-material-import.png; warning/error logs empty. An outdated drop-hint assertion was corrected to the current router wording after the initial integrated run failed. No full historical gate or OS dragging claim.

Commands: pnpm exec vitest run tests/unit/{dxf-merged-material,dxf-simplify-dialog,stencil-dxf,browser-flows}.test.ts; pnpm exec tsc -p tsconfig.json --noEmit; pnpm --filter @gerber-studio/web build; scoped pnpm exec biome check; pnpm format / format:check; .venv/Scripts/python.exe -m ruff format . / --check; pnpm check:styles; pnpm check:browser-apis. Next: user use/review; M16 unchanged.
