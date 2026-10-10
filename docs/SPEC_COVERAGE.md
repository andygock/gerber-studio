# Gerber specification coverage

The table records actual stage coverage. M01/M02 support disjoint circle/rectangle flashes and circular-aperture G01 strokes, independently checked against approved F001â€“F003/F005/F006/A001. Touching/overlapping shapes are conservatively blocked until M03.

Status codes: `N` not implemented; `P` partial; `Y` fully implemented for documented scope; `V` independently verified; `X` deliberately unsupported. `V` requires approved reference fixtures and passing tests.

| Feature | Parse | Interpret | Preview | SVG | DXF | Independent fixtures |
| --- | --- | --- | --- | --- | --- | --- |
| FS format and zero suppression | Y | Y | P | P | P | Approved FS26 seeds; other widths/trailing/incremental have draft syntax regressions |
| MO mm/in | V | V | P | V | V | Approved F001â€“F006 |
| D01/D02/D03 | V | V | P | V | V | Approved F001â€“F003 |
| G01 linear interpolation | V | V | P | V | V | Approved F003; circular apertures only |
| G02/G03 arcs and I/J | Y | V | P | V | V | F008–F010/F017; G74/G75; wide partial or overlapping-cap sweeps explicitly rejected |
| G36/G37 regions | Y | V | P | V | V | F004/F013/F014/F016; closed lines/arcs, holes and islands |
| AD circle/rectangle/obround/polygon | Y | P | P | P | P | Approved C/R geometry; O/P/hole modifier syntax tested, geometry blocked |
| AM macro primitives/variables | P | X | X | X | X | Statements/expressions parsed; signatures/evaluation/geometry remain M06 |
| LP dark/clear polarity | Y | V | P | V | V | F004/F011–F015/F018; per-layer ordered union/subtraction |
| AB aperture blocks | P | X | X | X | X | Basic syntax/raw bodies only; geometry/semantics remain M06 |
| SR step-and-repeat | P | X | X | X | X | Basic syntax/raw bodies only; geometry/semantics remain M06 |
| LM/LR/LS transforms | P | X | X | X | X | Basic syntax/raw bodies only; geometry/semantics remain M06 |
| X2/X3 attributes | P | X | X | X | X | Basic syntax/raw bodies only; geometry/semantics remain M06 |
| Image polarity/negative image | N | N | N | N | N | Not started |
| Legacy/deprecated input handling | N | N | N | N | N | Not started |
| Multi-file aligned Gerber layer import (M01) | V | V | P | P | P | Approved A001; per-layer exports |
| Browser drag-and-drop and `multiple` picker (M01) | Y | Y | P | P | P | Shared adapter tested; browser automation opt-in, not run |
| ZIP archive input (M07) | N | N | N | N | N | Approved A001 |

Parser library packaging is independently tracked in `docs/PARSER_LIBRARY.md` and must pass the `test:parser-package` suite before M02 completion. Drag/drop controls, independent source state and alignment are tracked in `docs/IMPORT_AND_LAYERS.md`.

Reference revision: Ucamco Gerber 2026.05. Make a full command and state-transition checklist as part of M02/M06 using the official specification.

M02 package 0.1.0 passes packed Node ESM/strict declarations and browser-platform bundling plus isolated VM execution. Four hash-verified official Ucamco corpus files pass syntax parsing locally (A_drill_file, sample_macro, SMD_prim_20/21); no broad corpus or geometry claim follows. Syntax draft table is independently specified before implementation and hashed in the manifest. Browser interaction automation has not run.
