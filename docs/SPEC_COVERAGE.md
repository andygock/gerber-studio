# Gerber specification coverage

The table records **implementation status**, not the specification's capability. No feature is implemented in this planning kit. Update per fixture, per interpreter feature and per output. Do not infer geometry support from successful tokenisation.

Status codes: `N` not implemented; `P` partial; `Y` fully implemented for documented scope; `V` independently verified; `X` deliberately unsupported. `V` requires approved reference fixtures and passing tests.

| Feature | Parse | Interpret | Preview | SVG | DXF | Independent fixtures |
| --- | --- | --- | --- | --- | --- | --- |
| FS format and zero suppression | N | N | N | N | N | Draft seeds |
| MO mm/in | N | N | N | N | N | Draft seeds |
| D01/D02/D03 | N | N | N | N | N | Draft seeds |
| G01 linear interpolation | N | N | N | N | N | Draft seeds |
| G02/G03 arcs and I/J | N | N | N | N | N | Not started |
| G36/G37 regions | N | N | N | N | N | Draft seed |
| AD circle/rectangle/obround/polygon | N | N | N | N | N | Partial drafts |
| AM macro primitives/variables | N | N | N | N | N | Not started |
| LP dark/clear polarity | N | N | N | N | N | Draft seed |
| AB aperture blocks | N | N | N | N | N | Not started |
| SR step-and-repeat | N | N | N | N | N | Not started |
| LM/LR/LS transforms | N | N | N | N | N | Not started |
| X2/X3 attributes | N | N | N | N | N | Not started |
| Image polarity/negative image | N | N | N | N | N | Not started |
| Legacy/deprecated input handling | N | N | N | N | N | Not started |
| Multi-file aligned Gerber layer import (M01) | N | N | N | N | N | Draft A001 |
| Browser drag-and-drop and `multiple` picker (M01) | N | N | N | N | N | Draft A001 |
| ZIP archive input (M07) | N | N | N | N | N | Draft A001 |

Parser library packaging is independently tracked in `docs/PARSER_LIBRARY.md` and must pass the `test:parser-package` suite before M02 completion. Drag/drop controls, independent source state and alignment are tracked in `docs/IMPORT_AND_LAYERS.md`.

Reference revision: Ucamco Gerber 2026.05. Make a full command and state-transition checklist as part of M02/M06 using the official specification.
