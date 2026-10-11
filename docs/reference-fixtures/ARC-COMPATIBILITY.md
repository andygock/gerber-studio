# Arc compatibility independent review

Reviewer: Codex, 2026-10-12, under Andy's standing fixture-review authorisation. No private Gerber input was accessed. References were prepared and reviewed before production implementation.

## Source and mathematical authority

Ucamco Gerber 2026.05 §4.7.2.2 permits finite-resolution arc deviation: a continuous monotonic curve must connect the exact start/end points inside the band between the two source radii. It prescribes no fixed maximum source deviation. §4.14's downstream image-processing tolerance is a separate matter. The project retains its existing documented 5 µm geometry approximation budget; this work does not claim full ±0.5 µm specification conformance.

Official local PDF: `tests/fixtures/official/downloads/gerber-layer-format-specification-revision-2026-05_en.pdf`, SHA-256 `ac9e9899f573d69e472b2112f1ae879c70f6cd13e17db41a1c885caf69961662`. Source: https://www.ucamco.com/en/guest/downloads/gerber-format.

F047: radius-4 mm counterclockwise quarter stroke ending at (0,4.00001), beam radius 0.05 mm. F048: corresponding 270° stroke ending at (0,-4.00001). F049: rounded quarter closed to the origin as a region. F050: F047's coordinates and aperture in inches, scaled by 25.4 into physical millimetres.

The source deviation is 0.00001 mm for F047–F049, and 0.000254 mm for F050. Both exceed the old FS36 two-increment admission bound while remaining small compared with each radius. Numerical source coordinates remain exact.

## Independent construction and checks

`scripts/reference/arc-compatibility.py prepare` uses no project imports. For each polar quadrant, the perpendicular bisector selects the nearest endpoint-equidistant centre. The endpoints and a derived midpoint are passed to unrelated ezdxf 1.4.3 `ConstructionArc.from_3p`. Centre/radius agreement is checked within 1 nm; 1001 radial samples per piece stay inside the local radial band. Authored DXF ARC entities are saved, independently reread and audited. Expectations use circular sector plus triangle integrals for the region, and centreline length × beam width plus end-cap area for strokes. The multi-piece tangent kink and existing Boolean tessellation are covered by the explicitly recorded area tolerance; this is not an assertion of exact production area.

The installed unrelated reader is gerbv `v2.13.0-88-gb941a4a5`. All four original programmes render with exit 0 and empty logs using `--export=svg --units=mm --border=0`. Its SVG serialises inch values to three decimals, so those files are supplemental visual/syntax evidence, not nanometre numerical oracles. `review-arcs.ts` puts both tools into the same independently defined millimetre frame (gerbv inch geometry is scaled by 25.4); it does not modify their geometry. Reviewed `review.png`: quarter strokes, major stroke orientation, closed solid sector, and inch dimensions agree visually. No production-generated expected data was used.

Decision: approve F047–F050 for their independently derived geometry and original-reader compatibility. Hashes of sources, expectations, evidence, DXFs, SVGs and review image are recorded in the manifest. Earlier approved reference bytes remain frozen.

## DXF line-ending review, 2026-10-12

The first save revealed that ezdxf emitted CRLF while Git stores DXFs as LF. Codex independently re-read all four references before and after CRLF-to-LF conversion: centres, radii, start/end angles and entity counts are exactly identical; audits remain clean. This byte-only reference amendment is approved to make checksum verification reproducible on fresh checkouts. Old/new hashes and reviewer/date are retained in `line-ending-review.json`; the manifest reflects LF bytes. The reference generator now normalises DXFs before initial hashing. Source Gerbers, mathematical expectations, images and all earlier approved fixture bytes are unchanged.

## Implementation scope and limits

The new source-deviation budget is an explicitly configurable project admission limit, not a Ucamco validity rule. Reconstructed pieces must preserve endpoints, directed traversal and the source radial band. Unstable or nonsensical centres, missing state, gross deviations beyond that budget and existing unsupported stroke/Boolean cases remain diagnosed failures. G74 recovery beyond 90° would be a warned legacy compatibility exception, not modern specification conformance.

## Near-quarter legacy compatibility review, 2026-10-12

F051/F052 independently specify counterclockwise/clockwise radius-4 mm strokes from (4,0) to (-0.00001,±4). Their angular excess is atan(0.00001/4), corresponding to 10 nm tangential displacement; radius deviation is approximately 0.0000000000125 mm. This isolates the former almost-exact 90° rejection from radius admission. Primary §8.1.10 still requires ≤90°: these sources are deliberately non-conforming compatibility examples, not normative G74 fixtures.

Before production changes, `quadrant-fixtures.py prepare` derived sweep, area and bounds independently; original-source gerbv v2.13.0-88-gb941a4a5 returned exit 0/empty logs, as did explicit signed-offset G75 controls. Its rounded SVG paths agree up to signed zero. Reviewed `quadrant-review.png` in the same fixed millimetre frame: direction, quarter stroke shape and orientation agree with mathematical drawings. Raster/three-decimal SVGs do not establish sub-micron truth; exact endpoint/radial-band numerical tests do. Codex approves F051/F052 specifically as evidence for warned, bounded legacy recovery, with source/expectation/control/image/evidence hashes and separate approval-quadrants.json. Original F047–F050 remain frozen.

Recovery policy: prefer a fully eligible ≤90° candidate; only if none exists, legacy mode can accept excess angular travel up to atan(maxArcDeviationMm/source radius), additionally capped at 1°. Preserve the endpoint and actual traversal rather than clamping to 90°. Emit ARC_QUADRANT_ROUNDING. Modern-only mode and a zero deviation budget do not enable this exception; large quadrant errors remain fatal.

## Coordinate-word compatibility evidence, 2026-10-12

Separate parser scope: uniquely named X/Y/I/J fields can be identified independently of order. Canonical modern order remains G/X/Y/I/J/D. The authored syntax table records exact named lexemes and negative cases before production edits. `field-order-compatibility.py` used approved F001/F008 as independent geometric truth, permuted only their coordinate words, and rendered both canonical and permuted programmes with unrelated gerbv. Both pairs have exactly identical SVG geometry elements, zero exit status and empty logs. Source/renderer/table hashes and review are recorded under `syntax/field-order-reference` and registered in the manifest. This establishes an unambiguous warned reader-compatibility exception; it does not approve arbitrary control/operation ordering or alter approved fixtures.
