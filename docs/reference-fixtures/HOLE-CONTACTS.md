# Hole/hole contact reference review — 2026-10-12

Prepared before production edits by `scripts/reference/hole-contacts.py`, with no production-package imports. Project-authored CC0 FS36 region/polarity sources use millimetres or inches. Decimal shoelace cross-checks exact mathematical areas; unrelated ezdxf constructs/re-reads closed LWPOLYLINE references and audits with zero errors. Gerbv 2.13.0 accepts all six with exit 0 and empty stdout/stderr, independently renders SVG/PNG, and Codex visually reviewed every PNG against the separate analytical SVG constructions before approval. Existing approved bytes are unchanged.

| Fixture | Construction | Area mm² | Bounds mm | Material interiors / holes / contours |
| --- | --- | --- | --- | --- |
| F063 | 6 mm square minus two 2 mm squares at (1,1) and (3,3), touching at (3,3) | 36−4−4 = 28 | (0,0)–(6,6) | 1 / 2 / 3 |
| F064 | 10 mm square minus an 8 mm hole; 6 mm island minus two corner-touching 2 mm holes | 100−64+36−4−4 = 64 | (0,0)–(10,10) | 2 / 3 / 5 |
| F065 | Two corner-touching 4 mm outer squares, each with a 1.5 mm² triangular hole meeting the same outer corner | 16−1.5+16−1.5 = 29 | (0,0)–(8,8) | 2 / 2 / 4 |
| F066 | F063 translated by (179,141.599987) mm; contact at the reported (182,144.599987) mm | 28 | (179,141.599987)–(185,147.599987) | 1 / 2 / 3 |
| F067 | Three disjoint-interior triangles of area 2, 2 and 1 mm² inside a 6 mm square, all meeting only at (3,3) | 36−2−2−1 = 31 | (0,0)–(6,6) | 1 / 3 / 4 |
| F068 | 1 inch square minus two corner-touching 0.2 inch squares, with exact 25.4 mm/in conversion | (1−0.04−0.04)×25.4² = 593.5472 | (0,0)–(25.4,25.4) | 1 / 2 / 3 |

F066 is a project-authored synthetic reference at the supplied contact coordinate, not the private input. Hole counts mean separately nested clear-boundary loops with disjoint interiors; shared points neither subtract extra area nor create a positive-width channel. Parent ownership remains authoritative. F064's selected material areas are 36 and 28 mm²; each F065 material item is 14.5 mm² with exactly its own triangular hole, despite four loops meeting at one coordinate.

Supported cases should keep all loops simple and closed, preserve fill and selection exclusion at hole contacts, and introduce no artificial bridges/gaps. Holes with different parents are evidenced here with those sibling outer parents also sharing the contact. This does not establish arbitrary ancestry-contact support or native CAD filled-HATCH interoperability. Source/expectations/reviewed PNGs/independent SVGs/DXFs are frozen through `tests/fixtures/hole-contacts/approval.json` and the manifest.

Approval: Codex, 2026-10-12 under Andy's standing independent-fixture authorisation, after mathematics, independent source acceptance, DXF readback/AUDIT and visual review.
