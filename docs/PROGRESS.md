# Project progress

**Status:** IN_PROGRESS
**Active milestone:** M06
**Last completed milestone:** M05
**Current branch:** milestone/M06
**Last verified tag:** milestone/M05
**Last updated:** 2026-10-11 (Australia/Sydney)

M05 completed through eleven passing gates, retaining separate buildable commits 927b168, ebe18c9 and ed67780; annotated milestone/M05. No history was squashed or rewritten. CAD outline import passed in OpenSCAD; that importer does not support HATCH. LibreCAD remains stopped and must not be launched.

M06 independent truth was built and reviewed before production changes: 22 authored cases F020–F041, analytical SVG/DXF, source-specific mathematical derivations, second ezdxf area/bounds/audit calculations and gerbv reference renders. Six original advanced gerbv renders reject or disagree with official block/transform/repeat rules; those outputs are quarantined. All 22 specification-derived flat equivalents cross-render correctly. None of the converter outputs establishes truth. Original-source renderer agreement is partial and explicitly distinguished from independent mathematical approval.

Typed advanced parser 0.2.0 retains raw bodies plus discriminated AB/SR/LM/LR/LS and X2/X3 fields, nested block grammar and exact spans. Geometry accepts resolved compound boundaries while preserving analytical curves. Advanced interpreter and UI implementation is currently in the working tree: macro primitives and arithmetic, holes, blocks, repeat order, loaded transforms, metadata snapshots and inspector. Package and production builds pass. Ninety-six parser/advanced tests, six portable advanced AST tests, four DOM flows and 22 SVG plus 88 DXF read-backs pass. All 11 official corpus programmes passed syntax and supported interpretation in the recorded feature audit; numerical truth is not inferred. Independent review found wrapped macro whitespace and cross-domain attribute-name collisions; both are fixed with regressions, along with explicit macro coordinate bounds. Final browser and completion gates remain pending.

Parser/reference checkpoint d09a584 is saved after isolated build, 67 parser tests and standalone packed installation/declaration/browser-bundle checks. Next: commit the buildable advanced interpreter/UI section. Finish the official audit and final authorised in-app checks, run twelve M06 completion gates, preserve checkpoints with fast-forward main and tag. Stop after M06.
