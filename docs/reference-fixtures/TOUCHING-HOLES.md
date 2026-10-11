# Touching outer/hole contour review — 2026-10-12

Prepared and reviewed before feature implementation using `scripts/reference/touching-holes.py`, which imports only independent reference helpers and unrelated ezdxf. New project-authored CC0 sources use established FS36/mm-or-inch/G01/G36/G37/LP syntax. Gerbv 2.13.0 accepted all five with exit 0 and empty stdout/stderr. Codex visually reviewed every saved PNG: all clear holes and point contacts agree with separate analytical SVGs. Decimal shoelace mathematics independently establishes areas; ezdxf constructed, re-read and audited exact closed LWPOLYLINE references with zero errors. Production interpretation/rendering is not reference truth.

| Fixture | Construction | Exact area mm² | Bounds mm | Material interiors / hole loops / contours |
| --- | --- | --- | --- | --- |
| F058 | Two 4 mm squares touching at (4,4); first has a triangular hole with vertices (4,4), (2,3), (3,2), sharing that contact | 16−1.5+16 = 30.5 | (0,0)–(8,8) | 2 / 1 / 3 |
| F059 | 10 mm square frame with an 8 mm hole; 4 mm island at (2,2) with a 2 mm-diagonal diamond touching its right edge | 100−64+16−2 = 50 | (0,0)–(10,10) | 2 / 2 / 4 |
| F060 | 6 mm square with two 2 mm-diagonal diamond holes touching opposite outer edges | 36−2−2 = 32 | (0,0)–(6,6) | 1 / 2 / 3 |
| F061 | Immutable F056 construction translated by (181.789921,106.9536) mm; contact exactly at the reported (185.789921,108.9536) mm | 16−2 = 14 | (181.789921,106.9536)–(185.789921,110.9536) | 1 / 1 / 2 |
| F062 | 1 inch square minus a diamond centred (0.75,0.5) inches, diagonals 0.5 inch, touching the right edge | (1−0.125)×25.4² = 564.515 | (0,0)–(25.4,25.4) | 1 / 1 / 2 |

F061 is an independently authored synthetic case using the reported coordinate, not the user's private file. F056's existing immutable source, mathematical truth and references are also reused without changing their approved bytes or historical supported/rejected flag. The new admission policy is recorded in current coverage and regression tests, separately from that historical fixture metadata.

Each loop remains closed and simple. A point contact changes neither area nor fill. Hole counts mean nested closed clear-boundary loops; a point-contact loop does not acquire a positive-width channel to the exterior. F058 specifically requires authoritative hole ownership: a hole vertex on both outer boundaries must not attach the hole to both selection items. Its material item areas are 14.5 and 16 mm². F059's are 36 and 14 mm². No geometry repair, bridge, gap or tolerance change is required.

Approval: Codex, 2026-10-12 under Andy's standing independent-fixture authorisation. Source, mathematical metadata, reviewed PNGs and independent SVG/DXF references are frozen through `tests/fixtures/touching-holes/approval.json` and the manifest. Existing fixture bytes stay unchanged. Native CAD filled-HATCH interoperability is not established by reference construction/AUDIT alone.
