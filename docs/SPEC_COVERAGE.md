# Gerber specification coverage

The table records actual stage coverage. M01/M02 support disjoint circle/rectangle flashes and circular-aperture G01 strokes, independently checked against approved F001â€“F003/F005/F006/A001. M03 adds bounded arcs, regions and ordered Boolean resolution; M04 verifies their shared contour-based preview plus interactive controls. Non-manifold point tangencies fail explicitly.

Status codes: `N` not implemented; `P` partial; `Y` fully implemented for documented scope; `V` independently verified; `X` deliberately unsupported. `V` requires approved reference fixtures and passing tests.

| Feature | Parse | Interpret | Preview | SVG | DXF | Independent fixtures |
| --- | --- | --- | --- | --- | --- | --- |
| FS format and zero suppression | Y | Y | P | P | P | Approved FS26 seeds; other widths/trailing/incremental have draft syntax regressions |
| MO mm/in | V | V | V | V | V | Approved F001â€“F006 |
| D01/D02/D03 | V | V | V | V | V | Approved F001â€“F003 |
| G01 linear interpolation | V | V | V | V | V | Approved F003; circular apertures only |
| G02/G03 arcs and I/J | Y | V | V | V | V | F008–F010/F017; G74/G75; wide partial or overlapping-cap sweeps explicitly rejected |
| G36/G37 regions | Y | V | V | V | V | F004/F013/F014/F016; closed lines/arcs, holes and islands |
| AD circle/rectangle/obround/polygon | Y | P | P | P | P | Approved C/R geometry; O/P/hole modifier syntax tested, geometry blocked |
| AM macro primitives/variables | P | X | X | X | X | Statements/expressions parsed; signatures/evaluation/geometry remain M06 |
| LP dark/clear polarity | Y | V | V | V | V | F004/F011–F015/F018; per-layer ordered union/subtraction |
| AB aperture blocks | P | X | X | X | X | Basic syntax/raw bodies only; geometry/semantics remain M06 |
| SR step-and-repeat | P | X | X | X | X | Basic syntax/raw bodies only; geometry/semantics remain M06 |
| LM/LR/LS transforms | P | X | X | X | X | Basic syntax/raw bodies only; geometry/semantics remain M06 |
| X2/X3 attributes | P | X | X | X | X | Basic syntax/raw bodies only; geometry/semantics remain M06 |
| Image polarity/negative image | N | N | N | N | N | Not started |
| Legacy/deprecated input handling | N | N | N | N | N | Not started |
| Multi-file aligned Gerber layer import (M01) | V | V | V | V | P | Approved A001; grouped/per-layer SVG and DXF; mm/in; HATCH odd parity |
| Browser drag-and-drop and `multiple` picker (M01) | Y | Y | P | P | P | Actual DOM drop handlers tested; real in-app multiple picker, controls and Workers verified |
| ZIP archive input (M07) | N | N | N | N | N | Approved A001 |

Parser library packaging is independently tracked in `docs/PARSER_LIBRARY.md` and must pass the `test:parser-package` suite before M02 completion. Drag/drop controls, independent source state and alignment are tracked in `docs/IMPORT_AND_LAYERS.md`.

Reference revision: Ucamco Gerber 2026.05. Make a full command and state-transition checklist as part of M02/M06 using the official specification.

M02 package 0.1.0 passes packed Node ESM/strict declarations and browser-platform bundling plus isolated VM execution. Four hash-verified official Ucamco corpus files pass syntax parsing locally (A_drill_file, sample_macro, SMD_prim_20/21); no broad corpus or geometry claim follows. Syntax draft table is independently specified before implementation and hashed in the manifest. M04 adds recorded authorised in-app browser checks and screenshots; OS file dragging and preference emulation are not claimed.

M04 SVG artwork and closed outlines, mm/in physical dimensions, separate layer groups/colour/opacity and holes pass four independently constructed A001 XML/raster references. Camera invariants, exact coordinate entry and zoom-independent distance are tested. M03 canonical boundaries remain the geometry authority; screenshots are supplemental visual evidence. Advanced apertures still have partial preview support and unsupported geometry fails explicitly.

M05: DXF R2013 outlines and normal solid HATCH pass 24 independent boundary/area/topology/unit/audit cases plus grouped A001. Independent OpenSCAD 2021.01 imports nested outline holes/islands and dimensions; that importer rejects HATCH, which is independently read/audited by ezdxf. No GUI filled-mode claim.
