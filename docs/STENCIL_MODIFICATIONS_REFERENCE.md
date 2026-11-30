# Stencil modification reference contracts

Approved 17 October 2026 by Codex after independent read-only mathematical review and parent verification with unrelated ezdxf. Sources/quantities/hashes: tests/fixtures/stencil-modifications/manifest.json. Generator scripts/reference/stencil_modifications.py imports no production code. Initial reviewer home-perimeter symbolic expression and split-perimeter increment were incorrect; independent parent edge summation caught both before approval. Correct home perimeter is 9 + sqrt(5); split adds 3.6 mm, since 0.4 mm of outer edges is removed. All five independent DXFs pass unrelated readback/AUDIT. No existing golden changed.

Local coordinates: millimetres, Y up, centred W × H box. Directional end is +X. W=4, H=2, shoulder/notch depth d=1, nose/mouth height n=1 in reference cases. The complete vertex lists in the manifest form dimensioned shape definitions:

- Home plate: two corner cuts at +X with a flat nose of height n; shoulder at W/2 − d. Area WH − d(H−n)/2.
- Crown (inverted home plate): full-height triangular notch at +X; apex (W/2−d,0). Area WH − dH/2.
- V homebase: triangular notch of mouth height n at +X, with retained shoulders. Area WH − dn/2.
- U: rectangular +X notch of mouth height n and depth d. Area WH − dn.

Names vary by manufacturer; the UI describes these exact geometries rather than asserting universal commercial definitions. Width/height/depth/mouth are in local mm. Percent depth is a percentage of width; percent mouth is a percentage of height.

Rounding uses exact tangent fillets at every polygon corner, with fit checks on each adjacent edge. Convex/concave corners receive signed circular bulges. Invalid radius-fit or self-contact is refused; no morphological offset is represented as an exact fillet. Split removes a centred vertical strip after rounding. A 0.2 mm split of the unrounded reference shapes removes 0.4 mm² and adds 3.6 mm total perimeter, producing two components. Split counts/area are measured after Boolean resolution.

Operation order for Stages 1–3: obtain immutable target → establish axes/anchor → size existing material OR generate replacement shape → round → split → orient/flip → inherited placement → ordered layer replay. Shape replacement and resize are alternative edit kinds at this stage; composing them into saved multi-step production recipes belongs to later recipe stages. Source operand input snapshots are immutable: disabling another operation cannot accidentally resize an already modified output twice. Later source overrides of the same occurrence win; later physical masks remain absolute. A later physical edit prevents appending source operations, with explicit refusal. Adjusting earlier source operations replays later masks.

World offsets apply to world-mm material and are independent of inherited source scale. Local-axis sizing normalises source placement and transforms back once; resolved items require an explicit axes angle. Source definitions are not changed. Saved snapshots/project capabilities retain all adjustment dependencies. Physical outputs remain shared canonical material; original-source Gerber command reconstruction is not promised.

Rounded extension approval: tests/fixtures/stencil-modifications/rounding.json and four new rounded DXFs were approved before fillet implementation. Independent turning-angle area/perimeter corrections agree with unrelated ezdxf offset-line intersection centres/tangent projections, with clean readback/AUDIT. Positive radius domains are conservatively constrained by depth, mouth, shoulders and adjacent-edge setbacks. Bounds-centre placement may translate an asymmetric rounded contour relative to its original construction box; the independent SVG oracle applies that documented anchor before pixel comparison.

## Automatic pair-frame adapter — 17 October 2026

Before implementation, independent Python trigonometry and ezdxf polygon area/AUDIT checked the existing six-vertex4×2 home at0°,37°,90° and180°:7.5 mm² at every angle,15 per pair. Original frame bounds remain4×2 after inverse rotation. Pair axis is atan2(second.y−first.y, second.x−first.x); first/second inward directions differ by180°, outward adds180°. This is rigid placement of approved shapes, not a new shape definition or golden-fixture update. Synthetic source centres10 mm apart and rectangles rotated with each pair independently test the adapter, including percentage sizing in pair axes before final orientation. Match rows supply complete pair membership; the seed is stored separately by matching and must be included explicitly. Shared-partner rows and incomplete membership cannot establish unique pairing. Persisted pairs retain immutable input ownership, never live search indices.
