# Advanced window pane coverage dimensions

Codex independently verified this reference on 2026-11-26 before implementation. The 12 × 8 mm opening is centred at the origin and uses three columns and two rows. The fixed settings are X/Y webs 0.4/0.6 mm, X/Y margins 1/0.5 mm and radius 0.1 mm, except for the one solved dimension in each row.

| Solved dimension | Result (mm) | Cell width × height (mm) | Total area (mm²) |
| --- | ---: | --- | ---: |
| Horizontal web | 0.8 | 2.8 × 3.2 | 53.70849555921539 |
| Vertical web | 1.0 | 46/15 × 3.0 | 55.14849555921539 |
| Horizontal margin | 1.4 | 2.8 × 3.2 | 53.70849555921539 |
| Vertical margin | 0.8 | 46/15 × 2.9 | 53.30849555921540 |
| Corner radius | 0.3 | 46/15 × 3.2 | 58.41646003293849 |
| Horizontal web with a 0.2 × 0.2 mm hole at (−4, −2) | 0.8 | 2.8 × 3.2 | 53.66849555921539 |

Cell width is (12 − 2 X margins − 2 X webs)/3 and height is (8 − 2 Y margins − Y web)/2. Each cell area is width × height − (4 − π) radius². The hole falls wholly within the lower-left cell and subtracts 0.04 mm² from both output and original. The copper-reference example uses 120 mm² as denominator.

Standalone Python evaluated the formulas and built independent rounded DXF polylines. ezdxf 1.4.3 write, read-back and audit passed. The shoelace formula and circular-segment integral recovered each analytic area from the read-back vertices and bulges.

For uniform shrinking of the same grid at factor 0.8, the cells are 184/75 × 2.56 mm and radius 0.08 mm. Fixed centres produce X/Y margins 98/75 and 0.82 mm and X/Y gaps 76/75 and 1.24 mm. Target area is 0.64 times the unshrunk area.
