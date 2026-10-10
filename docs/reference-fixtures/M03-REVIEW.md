# M03 independent reference review

Status: **approved by Andy on 2026-10-11**, explicitly covering F007–F019 after review of this packet and the paired images. Recorded in `tests/fixtures/m03/approval.json`. The converter has not been used to define these expectations.

Review the paired [analytical / Tracespace images](../../tests/fixtures/m03/review-sheet.png). The left column comes from mathematical SVG construction; the right comes from unrelated `gerber-to-svg 4.2.8` parsing the Gerber sources. All 13 sources render without warnings and agree with the analytical physical bounds to 0.000001 mm. `check_m03.py` independently reads the ezdxf R2013 references and reconstructs their signed areas from circle radii and polyline bulges, agreeing to 0.000000001 mm². All reference drawings pass ezdxf AUDIT and use millimetres.

| ID | Construction | Area mm² | Holes / components |
| --- | --- | --- | --- |
| F007 | Diagonal 5 mm capsule, diameter 1 mm | 5 + π/4 | 0 / 1 |
| F008 | CCW quarter arc, centreline radius 4 mm, width 1 mm | 9π/4 | 0 / 1 |
| F009 | CW half arc below the origin, radius 4 mm, width 1 mm | 17π/4 | 0 / 1 |
| F010 | Full circular stroke, radii 4.5 / 3.5 mm | 8π | 1 / 1 |
| F011 | Dark circle radius 3 mm minus clear radius 1 mm | 8π | 1 / 1 |
| F012 | Two overlapping 4 × 4 mm flashes | 24 | 0 / 1 |
| F013 | 10 × 8 mm region minus 2 × 2 and 3 × 4 mm holes | 64 | 2 / 1 |
| F014 | 10 × 10 mm region minus 6 × 6 mm hole plus 2 × 2 mm island | 68 | 1 / 2 |
| F015 | Clear circle on empty artwork, then dark 4 × 4 mm rectangle | 16 | 0 / 1 |
| F016 | Circular region made from two semicircular edges, radius 2 mm | 4π | 0 / 1 |
| F017 | G74 unsigned-offset quarter arc, same artwork as F008 | 9π/4 | 0 / 1 |
| F018 | Radius 2 mm disk minus radius 1 mm hole offset 0.99 mm; gap 0.01 mm | 3π | 1 / 1 |
| F019 | Two 2 × 2 mm rectangles separated by 0.001 mm | 8 | 0 / 2 |

Sources, exact contour descriptions, physical bounds, analytical SVG/DXF and external renders are in `tests/fixtures/m03`. `viewer-evidence.json` records source and external render hashes. Inputs use explicit FS36 millimetres and G74/G75 semantics. The construction and second reader live separately under `scripts/reference`, with no imports from production packages.

Proposed curve boundary tolerance: 0.005 mm. Area comparison tolerance: 0.05 mm² for these small tessellated cases; exact intact curves should agree much more closely. The small-gap cases require topology checks as raster resolution alone cannot establish that the gaps remain open.

Approval must identify the reviewer and date and explicitly cover F007–F019. Passing checks does not imply approval. No approved M00 seed has been changed.
