# Geometry selection and pattern matching

**State:** IMPLEMENTED AND VERIFIED; Git completion is recorded in milestone/M10.
**Requested by:** Andy, 2026-10-11 (Australia/Sydney).  
**Delivery boundary:** Select artwork, find geometrically matching arrangements at any rotation, and inspect highlighted results. Stop here; Andy will decide future features separately.

## Purpose and observable outcome

The user selects pads using a marquee, Shift or Ctrl, then chooses **Find matches**. Gerber Studio finds arrangements with the same physical geometry and relative spacing elsewhere in the active layer, allowing translation and arbitrary rotation. The viewer highlights the source pattern and matching occurrences and lets the user inspect each result.

Matching supports geometry from any aperture the existing interpreter supports, including custom and compound shapes, curves and holes. It compares resolved geometry, never aperture numbers, macro names or component metadata. Equivalent visible geometry must match even when its Gerber construction differs.

Pad modification, stencil rules, geometry editing, modified Gerber output, pattern libraries, cross-layer searching and automatic component recognition are outside this plan. No new Gerber interpretation support is implied.

## Selection behaviour

### Selectable items

A selectable item is a connected filled component of the active layer's final resolved artwork, including its directly contained holes. A filled island inside a hole is a separate item. Disconnected pieces from one aperture are separate items; selecting them together includes them in one pattern. Touching or overlapping source objects that resolve to one filled component are one item. Source aperture boundaries do not split connected artwork.

This makes selection independent of the source representation. Artwork constructed with apertures, draws or regions uses the same contour-based path, without aperture modes or input classification controls. Empty artwork and clear holes are not selectable pads.

Only the active, visible, successfully interpreted layer with positive opacity participates. Other visible layers retain their preview but cannot enter the selection/search. Changing the active layer, removing/replacing/reinterpreting it or hiding it clears selection and results. Pan, zoom, resize, rename and layer reorder preserve item identity.

### Pointer and keyboard controls

Add **Select** alongside Pan, Measure and Inspect.

| Input in Select mode | Behaviour |
| --- | --- |
| Click a filled item | Replace selection with that item |
| Click empty space | Clear selection |
| Shift-click | Add the item; empty space preserves selection |
| Ctrl-click | Toggle the item; empty space preserves selection |
| Drag a marquee | Replace selection with fully contained items |
| Shift-marquee | Add fully contained items |
| Ctrl-marquee | Toggle fully contained items |
| Shift and Ctrl together | Ctrl takes precedence |
| Escape | Cancel an active gesture/search; otherwise clear selection and results |

Marquee containment tests the complete filled item, not merely its centre, in every drag direction. A small CSS-pixel movement threshold distinguishes clicking from dragging. Pointer cancellation releases capture and restores the pre-gesture selection. Clicking a hole cannot select its surrounding item; a filled island at that position remains selectable.

Use existing camera conversions for world coordinates. Keep picking allowances separate from matching tolerances and prevent them from turning holes into hits. Provide a compact, focusable item list with labelled keyboard selection controls, **Clear selection**, and a live selection count. Pan mode, zoom and measurement remain available.

## Pattern and result behaviour

**Find matches** snapshots selected geometry, its version and the tolerance. Require at least two items with distinct material centroids so their positions define rotation. A selection with coincident centroids receives a clear request to include another item with a distinct centre. This is a pattern requirement, not an aperture-shape restriction.

Search the entire active layer, including outside the viewport. Each match needs one distinct candidate item for every selected item under one translation and rotation. Scaling and reflection are excluded. A mirrored object can match if its actual geometry is rotationally equivalent.

Additional nearby items do not invalidate a result: this finds the selected arrangement, not an inferred footprint boundary. Missing items, changed spacing/dimensions, different holes or altered outlines invalidate it. Preserve overlapping occurrences and results that share items, including matches within regular grids.

Label the original selection **Source pattern** and exclude it from the count of other occurrences. Deduplicate by the set of candidate item IDs so symmetric rotations and equivalent assignments produce one occurrence. Retain orientation ambiguity; do not imply that a symmetric pattern has a unique component angle.

Distinguish source and matches by outline styles as well as colour. A compact result list shows occurrence number, physical position and rotation; label ambiguous rotations **Equivalent orientations**. Selecting a row focuses/highlights that occurrence without replacing the source pattern. Changing selection or tolerance invalidates results. Session state is sufficient; reusable pattern storage is deferred.

Run search with progress and cancellation. Version requests so stale Worker replies cannot restore old results. Show **No matches** only after exhaustive success; cancellation and resource limits must produce **Cancelled** or **Incomplete**. Geometry uncertainty is reported separately.

## Geometry and tolerance contract

All matching uses millimetre world coordinates and the shared immutable resolved geometry. Preserve contour closure, circles, arc bulges, components and holes. Different starting vertices, contour ordering, winding conventions or source units must not change a match.

Use each item's material centroid as its reference point, calculated with hole subtraction and analytical circle/arc contributions. Unlike an axis-aligned bounding-box centre, this point transforms consistently under arbitrary rotation. Do not infer it from source aperture definitions.

Default position and boundary tolerance: **0.010 mm (10 micrometres)**, doubled from 0.005 mm at Andy's request on 2026-10-11. It remains adjustable in millimetres. Independent fixtures retain their explicit test tolerances. Reject invalid values; never silently widen the chosen tolerance, scale geometry or merge holes to obtain a match.

Track coordinate rounding, clipping precision and actual approximation bounds. Candidate filtering must include these uncertainties. If an existing approximation cannot establish equivalence at the requested tolerance, report **Unverified at this tolerance** rather than a verified match or definitive mismatch. Do not assign exact geometry the document's configured maximum approximation error automatically.

Final verification checks positions, full filled boundaries, hole boundaries and topology after a shared rigid transform. Area, perimeter, bounds and signatures only filter candidates; none proves shape equality. Boundary comparison must include an explicit error budget for any curve subdivision. Pixel comparison or vertex-to-vertex comparison alone is insufficient.

## Architecture and relevant files

The current geometry package retains resolved contours and source shapes; the viewer inspects whole layers. Build selectable items from resolved contours rather than equating source shapes or metadata entries with pads. Cache items by layer geometry version. IDs survive camera and display changes but need not survive reimport.

| Area | Planned responsibility |
| --- | --- |
| `packages/geometry/src/selection.ts` | Component/hole extraction, centroids, bounds, identities, point/marquee queries and spatial index |
| `packages/geometry/src/matching.ts` | UI-free templates, candidate generation, rigid transforms, correspondence, verification and deduplication |
| `packages/geometry/src/index.ts` | Additive exports without changing the existing geometry contract |
| `apps/web/viewer/selection.ts` | Pure gesture/modifier state transitions |
| `apps/web/viewer/Viewer.tsx` and `Viewer.module.css` | Select tool, marquee, overlays and keyboard focus |
| `apps/web/viewer/PatternPanel.tsx` and `PatternPanel.module.css` | Selection controls, tolerance, status and result navigation |
| `apps/web/app/page.tsx` | Active-layer connection and lifecycle invalidation |
| `apps/web/workers/matching.ts` and `apps/web/viewer/matching-worker.ts` | Background search, progress, cancellation and versioned replies |
| `tests/unit/selection.test.ts`, `matching.test.ts`, `matching-worker.test.ts` | Geometry, interaction and Worker regressions |

New paths above are proposed. Selection/templates/results stay outside canonical geometry. Preview artwork and exporters continue consuming the same geometry. Use CSS Modules and existing tokens; preserve the 1200 × 640 desktop workspace. No parser or interpreter change is planned. Record any discovered contour-model constraint before changing that boundary; do not substitute aperture-based matching.

## Matching algorithm

1. Extract items with holes and construct a spatial index. Prepare conservative rotation-invariant descriptors, including material area, hole count and radius about the centroid.
2. Snapshot selected geometry relative to a common pattern origin, retaining template item identities.
3. Choose a well-separated pair of distinct centroids, favouring distinctive geometry. Enumerate compatible candidate pairs using descriptors and pair distances; consider both assignments where necessary.
4. Derive rotation from pair directions and translation from their positions. Generate arbitrary-angle hypotheses directly, without a fixed degree grid.
5. Query for candidates near every transformed template item. Include position error and rotation-estimation uncertainty in conservative search bounds so tolerance-edge matches survive filtering.
6. Resolve a complete one-to-one correspondence, including repeated identical shapes. A greedy nearest-item assignment must not miss a valid solution. Refine the rigid transform within its admissible uncertainty interval when rounded positions make the initial angle imperfect. Never fit scale or reflection.
7. Verify every item's position, complete boundary and hole topology. Deduplicate by sorted candidate IDs while retaining distinct overlapping occurrences and deterministic ordering.
8. Return occurrence IDs, template-to-candidate correspondence, transforms, verified residuals and uncertainty. Explicitly mark an incomplete search if transform, assignment, time or memory budgets are exceeded.

Measure candidate growth on repetitive grids before setting limits. Check cancellation inside expensive loops and allow Worker termination. Record runtime and retained-data measurements on representative layers within existing import limits; a bounded search must not claim an exhaustive count after stopping early.

## Independent reference fixtures

Follow `docs/REFERENCE_FIXTURES.md` and preserve approved goldens. Existing shape, hole, macro and mixed-unit cases provide regressions but do not approve the new matching behaviour. Before production geometry work, author new mathematical arrangements and independently enumerated expected occurrence sets. Allocate fixture IDs after inspecting the manifest. Use generators independent of production code and unrelated tooling to validate source geometry; freeze reviewer, date, provenance and hashes.

Required cases:

- Asymmetric patterns at 0°, 90°, 180°, 270°, 17°, 37.5° and a negative angle, including negative coordinates and mm/in encodings.
- Circles, obrounds, polygons, rotated rectangles, concave macros, holes and compound/disconnected apertures; select all necessary pieces for compound patterns.
- Equivalent resolved geometry built from different aperture IDs, macros or graphical constructions.
- Near misses in spacing, size, outlines and holes; reflected asymmetric and scaled arrangements that fail.
- Symmetric patterns, repeated arrays, shared-item/overlapping occurrences and additional nearby pads.
- Clear holes, nested islands and merged/touching artwork that prove selection units and hole picking.
- Reordered contour starts, equivalent representations, rounded centroid pairs and cases immediately inside/outside tolerance.
- Coincident centroids, approximation uncertainty, cancellation, resource exhaustion and stale responses.

Application screenshots are supplemental evidence, not matching truth.

## Implementation steps

- [x] Independently approve reference fixtures and confirm the behaviour/tolerance contract.
- [x] Implement component extraction, centroids, identities and spatial indexing; verify holes, islands and merged artwork.
- [x] Implement the selection reducer and Select tool with click/marquee modifiers, keyboard controls and lifecycle invalidation.
- [x] Implement arbitrary-angle candidates, complete correspondence, geometry verification and symmetry deduplication.
- [x] Add the Worker with progress, cancellation, budgets and stale-response protection.
- [x] Add overlays/results and verify source distinction, navigation and uncertainty/incomplete states.
- [x] Run focused and integrated checks, authorised in-app interactions and performance measurements.
- [x] Update this plan and `docs/PROGRESS.md` with evidence. Guarded M10 completion defines the stopping point before future features.

Assign a normal milestone branch and register completion gates when implementation is separately requested. Do not repurpose M09, move completed tags or create worktrees. Use one checkout and one writer.

## Verification and acceptance

During implementation, build affected packages and run focused tests:

```text
pnpm build:packages
pnpm exec vitest run tests/unit/selection.test.ts tests/unit/matching.test.ts tests/unit/matching-worker.test.ts tests/unit/viewer.test.ts tests/unit/browser-flows.test.ts
```

Before implementation completion, run `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:reference`, `pnpm test:geometry`, `pnpm test:layers`, `pnpm test:svg`, `pnpm test:dxf` and `pnpm build`, plus the new independent matching-reference check once created. Export regressions establish that overlays do not affect artwork. Check standalone parser consumption if dependency boundaries change. Refresh applicable browser evidence when viewer fingerprints change; historical evidence is not fresh interaction verification.

Necessary local interaction checks use the in-app browser under Andy's standing authorisation. Review a 1200 × 640 workspace and a larger desktop viewport: marquee/modifiers, filled items and holes, keyboard selection, pan/zoom persistence, active-layer isolation, arbitrary-angle highlights, navigation and cancellation. This documentation-only task requires no browser checks.

Completion requires:

- [x] All supported aperture geometry uses the same path, with no aperture-type whitelist.
- [x] Selection follows the defined controls, with no empty-hole hits or cross-layer items.
- [x] Independently expected occurrence sets match at arbitrary angles, without symmetry duplicates or suppressed overlaps.
- [x] Complete shape, dimensions, spacing and topology are verified; metadata/signatures alone cannot establish a match.
- [x] Cancellation, limits, uncertainty and stale replies produce truthful states and responsive controls.
- [x] Selection/search leaves canonical geometry, source files and export results unchanged.
- [x] Applicable checks pass, limitations are recorded and delivery stops at selection/matching.

## Progress and decision log

2026-10-11: Planning requested. Repository inspection confirmed contour-based rendering, whole-layer inspection, shared mm geometry and Worker conventions. No feature implementation or new fixture approval has occurred.

Decisions: resolved connected geometry defines items; search the active layer; arbitrary rotation without scaling/reflection; preserve overlaps; complete item correspondence; stop before modifications. These keep matching independent of aperture definitions and future editing choices.

## Outcomes and next executable action

Implemented under M10 with approved F045/F046 and actual production browser evidence. All14 verification gates pass; final guarded Git completion is tracked in M10. Existing input/geometry support limits apply. Selection supports10000connected items/layer and patterns of2–64items; searches stop explicitly at10000results,100000correspondences,5million work steps or15seconds. Approximation uncertainty is conservatively document-wide because current contours have no individual error provenance. A result establishes geometry equivalence, not component identity or stencil suitability.

Stopping rule: follow the guarded M10 completion status and stop once complete, before modification features. See docs/milestones/M10.md for checkpoint evidence and precise recovery.

## Viewport policy

Match focus changes highlights and coordinate readout only. Preserve the user’s camera across mode changes, imports and resizing. Keep the pattern dock stable across modes; fit, zoom and pan require explicit user input.

## Single-item follow-up - 12 October 2026

Andy requested single-aperture matching. This extends the existing scope to one resolved connected material item, including its holes, with arbitrary rotation and translation. It does not compare D-codes or modify geometry. Independently specified truth before implementation: unchanged approved F045 has eight identical concentric radius-0.6/0.25 mm rings, eight 1.2 × 0.7 mm rectangles and eight congruent L items under independently authored rotations, including the arrangement-spacing distractor. A one-item search therefore finds seven other items of its family; that distractor is correctly included when arrangement spacing is irrelevant. Each corresponding F046 item retains the independently authored 37.5-degree rotated partner, including holes, curved contours and disconnected compound pieces treated individually.

Hypotheses come from analytic straight-edge directions, circle/arc-centre vectors and boundary landmarks relative to material centroid, then undergo the existing complete boundary and hole assignment verification. Resource limits/cancellation and approximation uncertainty remain explicit. Circle and rotationally symmetric items retain ambiguous orientation. Scale, reflection and matching solely from descriptors remain excluded. Use independent F045/F046 and directly authored mathematical circle/rectangle/chiral-hole expectations for regression truth; no new fixture approval or reference byte changes.

## Pair overlap review — 17 October 2026

Two-item searches retain all verified pair occurrences. The original pair starts selected. Click a match row, tick its checkbox or activate it with Enter/Space to accept/remove that pair; accepting an alternative replaces only accepted pairs sharing its pads. “Excluded” means unavailable alongside the present choices, not geometrically invalid. Clear choices retains results. Select non-overlapping matches proposes a deterministic greedy extension preserving manual selections; it does not prove maximum cardinality or component identity. Conflicting rows and their shared-aperture explanations remain inspectable.

All pairs have thin canvas connectors, including filtered and excluded candidates: faint dashed alternatives, solid selected pairs, cyan hover and gold conflicting alternatives. Connectors are display-only and follow the physical camera. Match filters optionally require whole pads inside a world-mm rectangle, a relative pair-axis angle modulo 180° and matching supplied .C identifiers within each pair. Missing/ambiguous component attribution remains unavailable; exact unchanged flash-contour equivalence is required, with no approximate source inference. Changing filters removes ineligible accepted targets; removing filters restores candidates for a fresh choice. Accepted pair membership, rather than the union of aperture IDs alone, supplies stencil directions and persisted recipe groups.

Independent chain expectations: six equally spaced identical pads A–F give source AB plus BC/CD/DE/EF. AB/CD/EF can coexist; choosing BC removes AB/CD and preserves EF. Selecting AB/CD/EF must not implicitly accept BC/DE even though their members are in the selected union. Geometry matching, tolerance/uncertainty and frozen F045/F046 truth remain unchanged. Native evidence and scoped checks are recorded in M16 and PROGRESS.

## Default tolerance — 17 October 2026

New/reset matching searches use 0.02 mm by default. Browser preferences and standalone viewer initialisation share the same default; missing or invalid saved values recover to 0.02 mm. Valid explicit saved tolerances are retained. The tolerance remains editable, in physical millimetres, and geometric verification/uncertainty contracts are unchanged.
