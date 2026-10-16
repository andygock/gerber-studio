# Independently verified reference fixtures

## Advanced stencil grid — 17 October 2026

Approved six exact rounded cells:46/15×3.2 mm, radius0.1, webs0.4/0.6 and margins1/0.5 in12×8 opening. Area58.828495559215 mm², perimeter74.169911184308 mm; coverage61.279682874183% original96 versus49.023746299346% copper120. Target48 uses homothetic scale0.903289054189. Independent read-only arithmetic plus unrelated ezdxf construction/readback/AUDIT before implementation; frozen hash in tests/fixtures/stencil-grid/manifest.json. Existing approved references unchanged.

## Stencil modification references — 17 October 2026

Approved synthetic home/crown/V/U polygons and rounded-rectangle DXF references: tests/fixtures/stencil-modifications/manifest.json. Independent read-only arithmetic review plus parent shoelace/edge sums and unrelated ezdxf readback/AUDIT precede shape implementation. Two initial reviewer perimeter expressions were corrected before approval; details in docs/STENCIL_MODIFICATIONS_REFERENCE.md. Existing approved source goldens remain frozen.

Merged nested DXF material reference (16 October): independently audited synthetic grid plates tile a 6×8 exterior of area48; four strictly internal radius0.5 circles subtract π, giving48−π mm², one component/four holes. Existing source bytes remain frozen. New mathematical approval: tests/fixtures/dxf-simplification/material-expectations.json. Only touching exterior shapes may merge; contacting nested boundaries and ambiguous parent ownership remain failures.

## DXF simplification references — 16 October 2026

Independent ezdxf1.4.3 construction, recursive block decomposition and clean AUDIT establish nested mm/in circle centre (10,22), radius 1 and rectangle bounds (8,20)–(10,24). A synthetic 2×2 grid of 3×4 rectangles has 16 input edges/12 unique edges and four radius-0.5 circles of total area π. Independent read-only reviewer confirmed similarity/base-point/reflection mathematics and rotated, unscaled MINSERT spacing with ezdxf virtual instances. Sources, hashes and approval: tests/fixtures/dxf-simplification/manifest.json; generator: scripts/reference/dxf_simplification.py. Existing approved Gerber references unchanged.

## Aperture library replacement references — 15 October 2026

Before D-code replay/placement implementation: independent rectangle algebra gives overlapping4×2 flashes union12 mm²; replacing the first by2×2 retains the second and yields10 mm². An8×8 plate, clear4×2 and later dark2×2 yields60 mm². Local rectangle centre(2,0), width2/height1, X mirror then90° rotation and scale2 about anchor(0,0), placed at(10,20), gives centre(10,16), bounds(9,14)–(11,18), area8 mm². scripts/reference/library_apertures.py independently checks arithmetic and builds/re-reads/audits unrelated DXF references; review and hashes are in tests/fixtures/aperture-library/manifest.json. These approve mathematical output representations, not new Gerber-source golden fixtures. Existing approved fixtures remain unchanged.

## Stencil preparation references — 15 October 2026

M16 mathematical resize/window-pane expectations were established before implementation and cross-checked by a read-only GPT-6 Luna reviewer using twelve Python arithmetic assertions. Parent independently constructed six closed DXF examples and re-read them using ezdxf1.4.3, verifying units, areas, boundary counts and zero-error/fix AUDITs. Frozen SHA-256 values and approval are in tests/fixtures/stencil-preparation/manifest.json; scripts/reference/stencil_preparation.py has no production imports. Scope is analytical stencil operations, not new Gerber-source goldens. Existing approved references remain unchanged.

## PDF independent references — 2026-10-13

Five unrelated ReportLab PDFs and frozen SHA-256 hashes in `tests/fixtures/pdf/cases.json` cover F004's 48 mm² ring, F006's 2.54 mm radius inch circle, A001's aligned separate mixed-unit layers/opacity, F014's 68 mm² nested island and independently authored touching square holes (56 mm²). `docs/reference-fixtures/M13-REVIEW.md` records approval, mathematical Bernstein cubic bounds and separation of vector accuracy from raster evidence. No existing Gerber fixture changed. PDF production verification uses pypdf and Poppler, never production-generated expectations.

## S001 stencil DXF references — 2026-10-13

Independent read-only reference-design review established expectations with elementary rectangle algebra and unrelated ezdxf1.4.3 before replacement geometry implementation. Parent recorded and independently constructed/re-read/AUDITed the DXFs with scripts/reference/stencil.py (no production imports). Frozen sources/checksums and numerical truth are in tests/fixtures/stencil/manifest.json. Reviewer: Codex and reference-design agent; approved2026-10-13 for this bounded boundary-input scope, not general DXF import.

Equivalent mm/in plates have area1290.32−161.29=1129.03 mm² and bounds(0,0)–(50.8,25.4), one hole. The12×8 boundary minus three windows of areas18,18,12 has48 mm² and three holes; its webs are1 mm. Two-point mapping(10,20),(30,20)→(100,50),(100,70) gives90° and translation(120,40), window bounds(112,40)–(120,52). A radius2 semicircle has area2π and bounds(0,−2)–(4,0); X reflection changes bulge+1 to−1 and bounds to(−4,−2)–(0,0). Subtracting2×2 or8×6 from20×10 yields196 or152 mm². Overlapping4×4 rectangles with2×4 intersection union to24 mm². Source syntax and loop areas were cross-checked by unrelated ezdxf, with zero audit errors/fixes. Existing approved Gerber references unchanged.

## Why they are mandatory

A converter and its own generated expected output can share the same mistake. Therefore a screenshot produced by the application, or DXF generated by its own serializer, **must never establish correctness**. Create independent, reviewed physical truth before implementing complex behaviour. The M00 fixture pipeline is a release-critical requirement.

## Levels of confidence

1. **Draft**: source and mathematical expected values exist but have not been cross-checked with an independent reader/viewer.
2. **Analytically checked**: expectations have a derivation independent of production geometry; exact quantities verified with a second calculation/program; fixture input syntax still needs independent validation.
3. **Approved**: source parses in an independent Gerber reference tool; expected dimensions/topology agree with independently inspected reference imagery/measurements; provenance, review and hashes are recorded. Per Andy's 2026-10-11 instruction, the agent may make and record this decision without requesting user approval. Independent mathematics and unrelated tools must establish truth; a successful production test alone cannot approve a fixture.
4. **Disputed/retired**: reference programs or specs disagree; quarantine from blocking gates until resolved and documented.

Only **approved** fixtures block release. Keep drafts in exploratory suites and identify them clearly. Do not overwrite baselines to silence failures.

## Golden manifest requirements

Store a version-controlled JSON manifest (`tests/fixtures/manifest.json`, schema below is a **draft template**). Each fixture entry includes: unique ID and scope; input file path/source licence/spec reference; input SHA-256; units and format; analytical expected bounding box, area, centroid if relevant, number of holes/contours, exact arc/circle descriptions, orientation where relevant; numeric tolerance; independent rendering tool version/options and saved screenshot SHA-256; reference DXF/SVG source and independent validation; named review evidence; approval status; known disagreements.

Every generated file gets a hash. If source/test file and manifest hashes disagree, verification fails. Do not allow implicit fixture approval through test runs. Keep expected geometry separate from exporter-specific serialisation so equivalent DXF encodings pass even if bytes differ.

## Reference fixture pipeline

**Step 1, define truth before code.** Write mathematical shape specifications and expected properties on paper/in independent scripts. Build simple examples by mathematical formula: circle, rectangle, capsule, annulus, polygons with Boolean subtraction and translated/rotated copies. Prefer compact exact dimensions and rational coordinates. Record formulae and units.

**Step 2, generate input independently.** Use a separate generator under `scripts/reference/` with no imports from `packages/`, and avoid sharing coordinate-decoding or aperture geometry helpers with the production converter. Include coordinate format and explicit Gerber commands. Consult the official Ucamco spec for legal syntax.

**Step 3, cross-check source syntax and picture.** Open each input in at least one unrelated Gerber viewer, ideally Ucamco reference viewer and Gerbv when coverage permits. Record software and version, options and screenshot. If the viewers disagree, resolve with specification analysis and do not label approved until resolved. Official Ucamco test cases are independent coverage sources, not automatically numerical oracles.

**Step 4, create independent output examples.** Generate expected SVG from the analytical shape without using the converter renderer. For DXF, use ezdxf to construct the same geometry analytically, run its auditor, then open in another CAD viewer where possible. These are reference **representations**, not necessarily byte-for-byte golden targets. Compare reconstructed geometry and metadata.

**Step 5, approve and freeze.** Attach source SHA-256, expected geometry fields, independent renders/measurements, reviewer, date, licence and approval state. Hash references. Document any numerical tolerance justified by tessellation and verification tool precision.

**Step 6, test on every milestone.** Use approved cases in required CI suite. Validate semantic geometry (bounds, area, topology, holes, arcs), SVG physical dimensions and fill-rule, DXF AUDIT/re-import. Use raster diff as a supplemental signal, not the sole truth.

**Step 7, update safely.** Proposed reference change must include old/new expected data, spec citation, reason, independent revalidation, reviewer and checksum changes. It must not be automatically accepted because new production output differs.

## Seed fixtures included in this planning kit

F001–F006/A001 are **approved by Andy on 2026-10-11**, with independent Tracespace, analytical SVG/DXF, Decimal arithmetic and hashed review evidence. This supersedes their initial planning-kit draft state. New M02 syntax tables remain explicitly draft specification-derived regression cases.

| ID | Gerber source | Shape and expected properties | Review state |
| --- | --- | --- | --- |
| `F001` | `f001-circle-flash.gbr` | Circle centred (5, 4), radius 1 mm; bounds (4,3)-(6,5); area π mm²; 0 holes | Approved 2026-10-11 |
| `F002` | `f002-rect-flash.gbr` | 4×2 mm rectangular flash centred (5,5); bounds (3,4)-(7,6); area 8 mm²; 0 holes | Approved 2026-10-11 |
| `F003` | `f003-round-track.gbr` | Diameter-1 mm circular-aperture stroke from (1,1) to (3,1); bounds (0.5,0.5)-(3.5,1.5); area 2+π/4 mm²; 0 holes | Approved 2026-10-11 |
| `F004` | `f004-clear-hole.gbr` | Dark rectangle x/y 1..9 with clear square x/y 3..7; area 48 mm²; bounds (1,1)-(9,9); 1 hole | Approved 2026-10-11 |
| `F005` | `f005-layer-mm-rectangle.gbr` | Layer A, mm rectangle 6×4 centred (25.4,12.7) mm, area 24 mm² | Approved 2026-10-11 |
| `F006` | `f006-layer-inch-circle.gbr` | Layer B, inch circle 0.2 inch diameter centred (1.0,0.5) inch = (25.4,12.7) mm | Approved 2026-10-11 |
| `A001` | `a001-aligned-mixed-units.zip` | Two Gerber sources F005/F006; expected **two distinct aligned layers**, combined bounds `(22.4,10.16)-(28.4,15.24)` mm; no merging | Approved 2026-10-11 |

This is a minimum smoke-test seed set, **not** sufficient evidence of broad Gerber compliance. Build the full reference suite as described below.

## Expanded fixtures required by milestones

**M00**: seeds plus invalid Gerber, units and coordinate format examples; parser-command golden expectations; A001 two-file alignment manifest; manifest generator and checksums; independent viewer verification of initial seeds.

**M02**: portable parser library fixtures (commands/spans/diagnostics), no state leaking across multiple parse calls; all documented coordinate modes, omitted coordinates, sign/zero suppression, aperture selection, units, errors and input extremes. Expected parser states independently tabulated.

**M03**: clockwise/anticlockwise quarter/half/full arcs and centre/radius; diagonal capsule; polygon clipping; region with two holes; nested islands; overlapping flashes; clear-first/dark-next; degenerate and near-tangent shapes. Expected area and boundary deviation from independently derived geometry.

**M04**: SVG viewBox/unit/orientation cross-check; layers with holes; mixed-unit layer alignment A001; repeated drag-and-drop and keyboard picker flows; transparency and visible groups; independent SVG examples; browser screenshot fixtures.

**M05**: independent DXF R2013 generated with ezdxf: circle, line/arc boundary with LWPOLYLINE bulges, hole in HATCH, multi-layer model-space document; validated `$INSUNITS`, layer tables and entity behaviour. Verify both reference and application outputs in an unrelated DXF reader.

**M06**: complete macros with variables/exposure, aperture blocks and transformations, step/repeat, LP interactions, X2/X3 semantics. Obtain independent Gerber renderer proofs and reviewer notes before declaring approved.

**M07**: extend already-working multi-file drag-and-drop to ZIP archives and batch output. Test multi-layer Gerber archives with varied input origins, duplicate names, alignment fiducials, non-Gerber files, malformed and highly compressed ZIPs.

**M08**: curated real-world design packages (with redistribution/licence permission), official Ucamco corpus inventory, benchmarks and fuzz seeds. Capture versions of tools used for the goldens.

## Verification and tolerance policy

- Coordinate values represented exactly by the input format should remain exactly scaled until explicit numeric approximation.
- Propose default curve approximation tolerance of 0.005 mm, with absolute max boundary deviation verified through an independent analytical or high-accuracy source.
- Verify **number and nesting of holes** and contour closure independently of raster comparisons.
- Compare DXF geometry by reading entities and reconstructing topology, never by file-byte comparison alone.
- Preserve orientation transformations in SVG/DXF as physical geometry, not CSS/display-only transforms when manufacturing output requires independent interpretation.
- Require correct measurements in mm and inches and compare both.
- If an independent renderer conflicts with mathematical specification, mark fixture `disputed` until investigated; do not auto-update the expected value.

## Suggested manifest shape

The included `tests/fixtures/manifest.json` is a proposal. Draft A001 is a multi-file fixture collection; its sources and archive have hashes, and it must receive independent cross-viewer approval before becoming a CI golden. Implement JSON Schema validation in M00, then extend it for analytical arcs, holes, rendering evidence and approval signatures. The current manifest contains the seven approved M00 seed/assembly entries. New syntax reference-file hashes record draft provenance and do not imply independent physical approval.

## Move-only region contours — 2026-10-13

Before implementation, independently validated a variant of approved F013 with `D02*`, a move to (20,20) mm and another `D02*` before each G37. These moves draw no segments: the analytical expectation remains 10×8−2×2−3×4=64 mm², bounds (0,0)–(10,8), one component and two holes. Ucamco 2026.05 §4.10 defines D01 segments and D02 contour termination; move-only pending starts contribute no boundary. Source specification: https://www.ucamco.com/files/downloads/file_en/554/gerber-layer-format-specification-revision-2026-05_en.pdf.

Independent gerber-to-svg 4.2.8 and sharp/librsvg render both programmes identically, without warnings; viewBox (0,0,10000,8000). Reviewer: Codex, 2026-10-13. Base source SHA256 22b79c13983144bc78f53e2b997a33d13b874bda94982116ee8fa9406110297e; variant f2f5fc532468e5303641e72b7ca8056825902fb2fb113591a02f9646e43ab812; identical SVG 4e710d62cb59d79b150fb1f53b7a91a03e8025b32eb8c27da0b85ee9e96679ff and raw RGBA f2e3d677c5a4036aa75af8e64b176c2831816cffa4c74de71b74035a303ed063. Local evidence: artifacts/region-moves/evidence.json. Existing approved fixtures remain unchanged; this is independently validated metamorphic coverage, not approval of the private sample artwork. Drawn degenerate contours must still fail, as must an entirely empty region.

## Full-circle offset radius — 2026-10-13

Before implementation, independently specified the full-circle regression as a 0.6 mm diameter aperture swept around a full circle of radius 0.3 mm: the result is a radius-0.6 mm disc centred at (9.609,91.991), area π×0.6²=1.1309733552923256 mm², bounds (9.009,91.391)–(10.209,92.591), one component/no holes. I/J define the radius directly; subtracting rounded absolute coordinates must not invent a positive inner radius. Independently rendered with gerber-to-svg 4.2.8, no warnings, viewBox (9009,91391,1200,1200), exact circular disc SVG. Reviewer: Codex, 2026-10-13; source SHA256 272097277cc26d667dc4f56cdc0466789a4ee872e073eb18b97808be14f8ffb2; SVG 84851996bb938f029f37b731c2d3fbcbeb04be6121f259a53ea5d13487f83392. Evidence: artifacts/region-moves/full-circle.svg. Approved fixtures unchanged; this analytical/independent renderer regression does not approve entire sample artwork. Genuine positive inner radii must remain holes.

## Region closure review — 2026-10-13

Before implementation, checked the hash-registered local Ucamco 2026.05 specification (§4.10, pp96–99) with pdftotext: D02 and G37 finalise only explicitly closed drawn contours; the terminal point must equal the starting point. Neither command adds a closing edge. Independently specified a triangle (0,0)→(2,0)→(0,2)→(0,0): area2 mm², bounds(0,0)–(2,2), one component/no holes. Omitting its final segment before G37 or a subsequent D02 is invalid and must yield INVALID_REGION with null geometry. The same rejection applies after valid preceding contours and to curved open boundaries; move-only pending starts remain inert and closed two-arc circles remain supported. No approved source/reference changes; invalid programmes are specification-derived regressions, not numerical goldens.

## Independent region contour fill — 2026-10-13

Before implementation, independently derived Ucamco 2026.05 §4.10 union semantics: two2×2 mm contours offset1 mm horizontally have union area4+4−2=6 mm² and bounds(0,0)–(3,2); a2×2 contour nested in a4×4 contour leaves area16/no holes; two coincident2×2 contours leave area4/no holes. Under clear polarity these same unions remove6/16/4 mm² from an enclosing plane. Each contour's direction is immaterial, and cut-in holes within one contour retain their fill interpretation.

Original source programmes render through unrelated gerbv2.13.0 as two independently filled SVG paths, with no diagnostics. Reviewer Codex,2026-10-13. overlap source/SVG SHA256 bf3c0cf2485fd9a4bf633f791100e7ff17f1bea86dba5ff7d6e0c47dea50c2f9 / 7f7aef8df0681bc6accb2e2376d29b767ba8328129bbb9ffab6d7c6114fccb7a; nested9c4083a4b08734bbb04c8762f5b030a701e83a002c23f4c81edacb8293b96e68 / 442cd91fc0fbcc48be02ae0676acece12fe534b16dd4e2f438158088110f0ca5; coincident c16bbc43f0c832ce1dd0d008b3ec30487a0d83273154b0a636be56b906a93fc3 / 7ea99fbf1126f9c71e5da1c80bb33097cd3732a51260867ab7745d932a9b246f. Evidence artifacts/deep-review/gerbv-union.json. Tracespace4.2.8 instead combines paths under EvenOdd and disagrees; that renderer's result is quarantined for this scope, not used as truth. Existing approved fixtures stay frozen. Interpreter contours must become separate operands; internal geometry's intentionally EvenOdd multi-contour Shape contract need not change.

## Exact source coordinate and arc admission review — 2026-10-13

Before implementation, independently specified incremental closure in rational decimal millimetres: (0,0)+(0.1,0)+(0.2,0.1)+(−0.3,−0.1) returns exactly to(0,0), triangle area0.005 mm². Unit conversion is exact multiplication by25.4 and omitted incremental axes have zero displacement. Closure must compare exact source positions, not epsilon-rounded floating differences. Explicit decimal compatibility follows the same rational model; extremely long numeric fields need bounded precision work rather than unbounded BigInt exponent growth.

For zero arc-deviation admission, independently derived squared-radius difference dx²+dy²−2(dx·i+dy·j). It must equal zero exactly. A source start(1000,0), end(0.044721,999.999999), I/J(−1000,0) gives difference−0.000000032158 mm² and 60-digit Decimal radial mismatch1.6079e−11 mm: zero budget must reject, at both origin and translation(90000,90000). An exact3–4–5 offset circle (I/J−0.3,−0.4; endpoint displacement−0.6,−0.8) has exactly equal radii and must retain0.5 mm radius under translation. Positive source-deviation budgets and approved fuzzy-arc references retain their existing scope; arc fitting should occur relative to the start before translation back. Expectations/reviewer Codex,2026-10-13, from independent decimal arithmetic/specification; approved references unchanged.

## Invalid region segment review — 2026-10-13

The local Ucamco2026.05 §4.10.3 explicitly forbids zero-length line segments, proper self-intersection, partial overlap and self-touch outside specified horizontal/vertical paired cut-ins. Independent source-coordinate review found a nonzero-area crossing walk(0,0)→(4,0)→(1,3)→(4,3)→(0,1)→(0,0) previously accepted as material. Invalid input has no specified material: these cases must fail before EvenOdd assigns it a picture. Exact predicates must not depend on absolute coordinate translation or a clipping-grid epsilon. A6×6 outer boundary with a paired horizontal cut-in to the reversed2×2 inner boundary has area36−4=32 mm² and one hole; that valid topology must remain. Full-circle-only contours and zero-degree historical G74 arcs retain their separate documented semantics. Line checks also apply to line portions of mixed curved contours; this change does not claim a complete analytic arc/arc or arc/line self-intersection validator. Pair work is explicitly bounded at2000000 candidate pairs per contour. Mathematical/specification review Codex,2026-10-13; approved fixtures unchanged.

Valid cut-in additionally cross-checked with unrelated gerbv2.13.0: no diagnostics and its SVG retains the paired bridge and inner loop. Source SHA256 a7c0347730547631947615cb9b538108295e667f497a224d41c67839ab53cca2; SVG8d20e010197227f3e1c69535972947e798681382de71c2de1767ad0d66df1024; local evidence artifacts/deep-review/cut-in-gerbv.svg. Reviewer Codex,2026-10-13; no existing golden replaced.

## Clipping-grid numerical review — 2026-10-13

Before implementation, independently computed integer-grid triangle offsets(0,0),(−13,33),(37,−94): signed twice-area1 grid², physical area0.5×10⁻¹² mm². Both origin and translated placements must fail the existing minimum-area gate of1 grid², rather than translation changing rejection into empty success. The permitted clipping range includes grid origin10¹⁴; exact integer coordinate round-trip was checked independently. Clipper's absolute-coordinate area products lose this cancellation. Local-coordinate area with an exact integer fallback near the threshold and local-origin Boolean evaluation must preserve decisions, orientation and integer boundaries under translation. Valid neighboring triangle offsets(0,0),(1,0),(0,2) have twice-area2 and must retain one component. Absolute floating-point source coordinates at extreme API ranges have representational uncertainty; exact analytical source contours remain authoritative and this is not a claim of arbitrary relative precision for sub-grid features at billion-millimetre offsets. Review Codex,2026-10-13; approved fixtures unchanged.

## Macro outline integrity review — 2026-10-13

A second source path shares the region rules: Ucamco2026.05 §4.5.1.6 requires primitive4 outline contours to obey §4.10.3. Independently specified the same proper-crossing walk as a five-edge outline primitive; prior interpreter accepted it with two components. It must fail aperture definition rather than assign unspecified material. Closed non-crossing triangle outline(0,0),(2,0),(0,2),(0,0) retains area2 mm²; the independently checked axial cut-in retains area32/one hole. Validation applies to the evaluated physical outline before rotation and does not change macro-expression arithmetic or approved macro fixtures. Reviewer Codex,2026-10-13, specification/analytical evidence above.

## Redundant region draw compatibility — 2026-10-13

Before implementation, independently checked a triangle (0,0)–(2,0)–(0,2) with three redundant linear D01 commands at (2,0). Their displacement is exactly zero: ignoring them preserves area2 mm², bounds(0,0)–(2,2), one component/no holes. Modern contour syntax forbids zero-length draws, so acceptance must remain a diagnosed compatibility exception, disabled by allowLegacySyntax:false. Independent Tracespace4.2.8/sharp renders are pixel-identical: base source SHA2568aa211ba2d610ef4aa2af22095a43e50f69a838e3fc2af62057e7bfd7e8dca41, variant a44fd1a7b1aef4f6996b11927918277595c381a0dbaff654a43cd4d2da420936, common RGBA SHA2561bc66e3d4fdcca5e6221f29ae9a356798d847921b311857107176808033690ec. Reviewer Codex,2026-10-13; evidence artifacts/region-compatibility/reference.json. No epsilon, implicit closure, self-crossing repair or approved-source change is authorised by this exception.

## Exact paired region retraces — 2026-10-13

Before implementation, independently checked a closed triangle plus A→B→A straight retraces, including a pair across the contour's start/end. A path followed immediately by its exact reverse contributes zero winding/area. Removing only such paired line segments preserves area2 mm² and triangle material, without changing the source current point or accepting an open path. Compatibility mode may diagnose and remove these inert pairs; strict mode retains the specification rejection. Real cut-in hole boundaries, partial overlaps, crossings and curved return paths must not be simplified as spikes. Independent Tracespace4.2.8/sharp pixels match on a fixed physical viewport: base source SHA2568aa211ba2d610ef4aa2af22095a43e50f69a838e3fc2af62057e7bfd7e8dca41; interior-pair source34dae1c04c94f09858e915389360bc26778a1106de59776be2910c1e0c73ad55; cyclic-pair source3e90f1fbbae16e5386aa2b057797952adc96d56d99aca9570e2765ea0429bbc6; common RGBA92f9c67c2796435bfba71b24fa9daed78e90c391d69fe13ca1dcdd01f264ea9f. Reviewer Codex,2026-10-13; evidence artifacts/region-compatibility/spike-reference.json. Approved sources unchanged.

## Macro contour compatibility parity — 2026-10-13

Before implementation, independently checked primitive4 triangle outlines with a duplicate vertex, an adjacent exact reverse line pair and a cyclic reverse pair. These describe the same area2 mm²/bounds(0,0)–(2,2)/one component/no holes as the base triangle. Each zero-edge or reversed pair contributes zero winding; default compatibility may remove only these identities, with diagnostics, after explicit closure. Strict mode and genuine crossings/overlaps remain fatal; empty outlines must not become successful apertures. Independent Tracespace4.2.8/sharp fixed-viewport pixels are identical: base source SHA256f437aef95d5dcc8170b624c94481068c416808b5ea661f88e886dab5154eb63f; duplicate58e68b611c28a24093cce94acc860eb409b743c0885307ec88ee117a47b97072; interior-retrace e4264d6e8809d9de007d8d41107137088e4cf88ddf75d3c7e9b359ff19923761; cyclic-retrace d96cc47ee09d57d7e31ad86d33903245575caa7176ba58397e9af18488218f3f; common RGBA73bad92f3a8a451ecdd1f7f08ac9d16a8f38643a7b339c90104ec23d783e570d. Reviewer Codex,2026-10-13; evidence artifacts/contour-compatibility/macro-reference.json. The initial rendering harness accidentally changed stroke-width while setting viewport width; corrected attribute matching established the comparison above. Approved references unchanged.

## Exact circular retrace compatibility — 2026-10-13

Before implementation, independently specified a triangle(0,0)–(10,0)–(0,10), area50 mm², with a semicircle from(10,0) to(10,10), centre(10,5), immediately followed by its exact reverse. Equal source centres/reversed endpoints/opposite directions and exact squared radii identify the same curve traversed twice in opposite directions: its winding and signed circular-sector terms cancel exactly. Opposite full-circle pairs likewise contribute zero. These identities may be removed only in diagnosed compatibility mode; strict mode retains rejection. Fuzzy fits, different centres and same-direction circular paths must not be cancelled. Snapshot rollback must remove all physical vertices added by the source arc, including full-circle midpoints. Cyclic pairs require the same identity proof and explicit original closure; source current position must remain unchanged. A same-centre pair in the same direction forms a disc, areaπ for radius1; different-centre opposite arcs through(0,0)/(2,0), centres(1,0)/(1,1), enclose areaπ/2−(π/2−1)=1 mm². Both must remain material. Reviewer Codex,2026-10-13; independent mathematics and Tracespace SVG curve-command inspection before code changes; existing golden sources unchanged.


Independent arc evidence artifacts/contour-compatibility/arc-reference.json: base source SHA256d88987e3111eebccc8a2d5988edbd1d44e0fa690d3a33f123d2c0cc8970fa318; semicircle-pair877821ab34b48237aad2b2bee540174744dfa3811ef484e378a263dd2a236435; full-pair1143d676588fc7695bc4abadce2b2781e059c37592920d8581b90148bace1610. Fixed-viewport source render material masks agree; librsvg produces113/114 faint antialias pixels along the zero-area curves (maximum alpha difference8/255), so raw pixels are not claimed identical. Tracespace SVG commands have identical radii/endpoints and opposite sweep flags; exact winding/sector cancellation is the numerical authority. This renderer artifact is supplemental evidence, not a tolerance repair or an approved golden change.
