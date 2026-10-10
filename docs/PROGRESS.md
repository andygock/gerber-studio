# Project progress

**Status:** M03_COMPLETED
**Active milestone:** M03
**Last completed milestone:** M03
**Current branch:** main
**Last verified tag:** milestone/M03
**Last updated:** 2026-10-11 (Australia/Sydney)

## Current objective

Complete authorised M03 and M04 with separate buildable checkpoints and standalone milestone commits/tags on main. No remote push or deployment.

## Implemented and verified

M03: immutable canonical contours, exact circular arcs/capsules, G74/G75 interpolation, regions, ordered dark/clear Boolean resolution, nested holes/islands, safe integer clipping, bounded tessellation and explicit degenerate/tangent failures. Canvas/SVG/DXF consume those same resolved boundaries. F007�F019 independently constructed and checked before implementation, approved by Andy and frozen. Existing F004 now converts correctly without modifying its reference truth. See ADR-003 and M03 review packet.

Andy authorised the agent to decide future fixture approvals after independent evidence and to run M04 checks using the in-app browser. Policy documentation reflects this; production-generated output cannot establish truth.

## Tests executed

`pnpm test:geometry` PASS: 21 tests including 150 deterministic rectangle union invariants and independent sagitta checks; 13 independent SVG/XML/raster and DXF exact signed area/winding/closure/AUDIT comparisons. `pnpm typecheck`, `pnpm lint` and 61 parser contract regressions PASS. Earlier small-circle and outdated parser expectations failed and were corrected. Full ten-gate `pnpm milestone:verify M03` PASS (105 unit tests); checkpoint 165d599. Final source-radius rounding regression added afterwards; completion reruns the final tree.

## Limitations

Partial arc strokes require aperture radius below centreline radius and non-overlapping caps; wider sweeps fail explicitly. Advanced apertures, macros, transforms, metadata geometry and ZIP remain later milestones. Boolean-altered curves use the documented 0.005 mm boundary target plus integer rounding. No broad corpus/CAD GUI claim. M04 interactive controls, Workers and browser evidence remain to implement.

## Next exact action

Verify the full M03 gate, commit the buildable geometry checkpoint, complete M03 and start M04. Resume any failed check recorded in artifacts/milestones/M03 before integration.
