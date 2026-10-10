# Gerber specification coverage

The table records actual stage coverage. M01 supports disjoint circle/rectangle flashes and circular-aperture G01 strokes, independently checked against approved F001–F003/F005/F006/A001. Touching/overlapping shapes are conservatively blocked until M03.

Status codes: `N` not implemented; `P` partial; `Y` fully implemented for documented scope; `V` independently verified; `X` deliberately unsupported. `V` requires approved reference fixtures and passing tests.

| Feature | Parse | Interpret | Preview | SVG | DXF | Independent fixtures |
| --- | --- | --- | --- | --- | --- | --- |
| FS format and zero suppression | P | P | P | P | P | Approved F001–F006 (FS26 leading absolute) |
| MO mm/in | V | V | P | V | V | Approved F001–F006 |
| D01/D02/D03 | V | V | P | V | V | Approved F001–F003 |
| G01 linear interpolation | V | V | P | V | V | Approved F003; circular apertures only |
| G02/G03 arcs and I/J | N | N | N | N | N | Not started |
| G36/G37 regions | N | N | N | N | N | Approved F004 |
| AD circle/rectangle/obround/polygon | P | P | P | P | P | Circle/rectangle verified; O/P geometry blocked |
| AM macro primitives/variables | N | N | N | N | N | Not started |
| LP dark/clear polarity | Y | P | P | P | P | Dark only; clear blocked until M03 |
| AB aperture blocks | N | N | N | N | N | Not started |
| SR step-and-repeat | N | N | N | N | N | Not started |
| LM/LR/LS transforms | N | N | N | N | N | Not started |
| X2/X3 attributes | N | N | N | N | N | Not started |
| Image polarity/negative image | N | N | N | N | N | Not started |
| Legacy/deprecated input handling | N | N | N | N | N | Not started |
| Multi-file aligned Gerber layer import (M01) | V | V | P | P | P | Approved A001; per-layer exports |
| Browser drag-and-drop and `multiple` picker (M01) | Y | Y | P | P | P | Shared adapter tested; browser automation opt-in, not run |
| ZIP archive input (M07) | N | N | N | N | N | Approved A001 |

Parser library packaging is independently tracked in `docs/PARSER_LIBRARY.md` and must pass the `test:parser-package` suite before M02 completion. Drag/drop controls, independent source state and alignment are tracked in `docs/IMPORT_AND_LAYERS.md`.

Reference revision: Ucamco Gerber 2026.05. Make a full command and state-transition checklist as part of M02/M06 using the official specification.
