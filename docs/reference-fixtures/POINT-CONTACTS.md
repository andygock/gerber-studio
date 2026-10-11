# Point-contact reference review — 2026-10-12

Prepared by `scripts/reference/point-contacts.py` without project package imports, before feature implementation. Project-authored CC0 inputs use the established FS36/mm/G01/G36/G37/LP region syntax. Gerbv 2.13.0 accepted all five sources with exit 0 and empty stdout/stderr and independently exported SVG and PNG. Codex reviewed every PNG before approval: source pictures agree with the separate mathematical SVGs and exact dimensions below. ezdxf constructed the independent closed LWPOLYLINE references, re-read them, audited with zero errors and cross-checked signed polygon areas using Decimal shoelace arithmetic. No production converter output established truth.

| Fixture | Independent construction | Area mm² | Bounds mm | Material interiors / holes / contours |
| --- | --- | --- | --- | --- |
| F053 | Two 2 mm squares at (0,0) and (2,2), sharing only (2,2) | 8 | (0,0)–(4,4) | 2 / 0 / 2 |
| F054 | Two corner-touching 4 mm square rings; each has a centred 2 mm square hole | 2 × (16−4) = 24 | (0,0)–(8,8) | 2 / 2 / 4 |
| F055 | 8 mm square minus a centred 6 mm square, plus two corner-touching 2 mm islands inside that hole | 64−36+4+4 = 36 | (0,0)–(8,8) | 3 / 1 / 4 |
| F056 | 4 mm square minus a diamond centred (3,2), diagonals 2 mm; hole touches outer boundary at (4,2) | 16−2 = 14 | (0,0)–(4,4) | 1 / 1 / 2 |
| F057 | F053 followed by a 1 mm clear square centred (2,2); cuts 0.25 mm² from each square | 8−0.25−0.25 = 7.5 | (0,0)–(4,4) | 2 / 0 / 2 |

Component counts refer to separate material interiors, consistently with selection items. Their closures can share a point without becoming a single selectable item. F056 was initially approved as reference truth for a rejected case; the subsequent touching-hole feature supports it using the same immutable source and expectations. Its frozen historical supported/rejected metadata is not current coverage; see `TOUCHING-HOLES.md` and `docs/SPEC_COVERAGE.md`. All boundaries are straight rational-coordinate polygons; physical bounds and areas are exact, with 1 nm numeric comparison tolerance. Independent DXFs are representations for semantic comparison, not serialisation goldens. No native CAD filled-HATCH interoperability claim follows from these references.

Approval: Codex, 2026-10-12, under Andy's standing independent-fixture authorisation. `tests/fixtures/point-contacts/approval.json` and the manifest freeze source, expectations, reviewed PNGs, independent SVGs and DXFs. Existing approved fixture bytes are unchanged.
