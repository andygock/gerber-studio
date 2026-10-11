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
