# Gerber specification coverage

Non-canonical coordinate-word ordering: default legacy mode recognises unambiguous unique X/Y/I/J permutations with FIELD_ORDER warnings, preserving lexical values and source spans. G prefixes and final D operations retain their ordering requirements; modern-only mode, duplicate/invalid offsets and unknown instructions remain strict. Independent syntax tables plus unrelated gerbv canonical/permuted F001/F008 equality establish compatibility; approved F001/F008 geometry remains unchanged. This is a parser compatibility exception, not expanded geometry-family support or normative modern syntax.

Legacy G74 boundary recovery is explicitly non-standard: eligible ≤90° centres are preferred; only if none exists can default legacy mode admit excess up to atan(maxArcDeviationMm/radius), capped at 1°. Exact endpoints/traversal remain intact and ARC_QUADRANT_ROUNDING is visible. Zero source budget and modern-only mode disable recovery. Independent F051/F052 cover CW/CCW 10 nm tangential perturbations with original/control gerbv evidence; larger quadrant errors remain fatal. These compatibility fixtures do not expand normative G74 conformance.

Arc-deviation follow-up: source start/end radii may differ within the configurable physical `maxArcDeviationMm` admission budget (default 0.005 mm). Exact endpoint-preserving circular pieces are checked against the complete source radial band; major rounded arcs are split into quadrant-sized pieces. Strokes and regions share that reconstruction, so preview/SVG/DXF retain consistent endpoints. Independently approved F047–F050 cover quarter/major/region/inch sources, with unrelated ezdxf construction/audit and gerbv visual checks. This project budget is not a normative Gerber validity limit. The existing 0.005 mm downstream Boolean approximation scope remains unchanged; full ±0.5 µm image-processing conformance is not claimed. Unstable/nonsensical centres, budget overflow and unsupported strokes remain fatal, with measured deviation and sweep diagnostics.

Expanded exposure limits default to 10,000 and can be adjusted through `maxExpandedExposures` in `gerber.config.json` or standalone interpreter options. Layer totals, aperture frames, repeat expansion and final geometry resolution enforce this setting. Other source/command, macro and vertex budgets remain separate; this change does not expand syntax or geometry-family support.

## Geometry selection and matching

M10 implements geometry-based selection of connected resolved material, retaining holes/islands and treating disconnected aperture pieces as separate items. Click/marquee, Shift-add, Ctrl-toggle and keyboard selection search the active layer at arbitrary rotations, without aperture-ID/type/metadata matching. Complete boundary/hole verification, symmetry deduplication, shared-item occurrences and cancellation are independently exercised by approved F045/F046, focused regressions and actual production in-app Worker evidence. All14M10verification gates pass; Git completion is tracked in the M10 report. This changes no Gerber interpretation or SVG/DXF geometry coverage and adds no modification/export mode.

Limits:10000connected items/layer,2–64items/pattern,10000results,100000correspondences,5million work steps and15s/search. Limits produce explicit incomplete states. Existing approximation uncertainty is conservatively document-wide; tight requested tolerances produce unverified comparisons rather than incorrect success. Source scaling/reflection and automatic component identity are outside matching scope. Source formatFS36 coordinate quantisation is1nm, distinct from the default5µm matching tolerance.

The table records actual stage coverage. M01/M02 support disjoint circle/rectangle flashes and circular-aperture G01 strokes, independently checked against approved F001–F003/F005/F006/A001. M03 adds bounded arcs, regions and ordered Boolean resolution; M04 verifies their shared contour-based preview plus interactive controls. Non-manifold point tangencies fail explicitly.

Status codes: `N` not implemented; `P` partial; `Y` fully implemented for documented scope; `V` independently verified; `X` deliberately unsupported. `V` requires approved reference fixtures and passing tests.

| Feature | Parse | Interpret | Preview | SVG | DXF | Independent fixtures |
| --- | --- | --- | --- | --- | --- | --- |
| FS format and zero suppression | Y | Y | P | P | P | Approved FS26 seeds; other widths/trailing/incremental have draft syntax regressions |
| MO mm/in | V | V | V | V | V | Approved F001–F006 |
| D01/D02/D03 | V | V | V | V | V | Approved F001–F003 |
| G01 linear interpolation | V | V | V | V | V | Approved F003/L011; solid C and deprecated solid R sweeps |
| G02/G03 arcs and I/J | Y | V | V | V | V | F008–F010/F017; G74/G75; wide partial or overlapping-cap sweeps explicitly rejected |
| G36/G37 regions | Y | V | V | V | V | F004/F013/F014/F016; closed lines/arcs, holes and islands |
| AD circle/rectangle/obround/polygon | V | V | V | V | V | F027–F029/F039–F041; zero C/no-artwork and contained circular/rectangular holes; D01 solid C/R |
| AM macro primitives/variables | V | V | V | V | V | F020–F026/F038; codes 1/2/20/21/22/4/5/6/7, arithmetic, local exposure; configurable reassignment; L001/L015–L019 |
| LP dark/clear polarity | Y | V | V | V | V | F004/F011–F015/F018; per-layer ordered union/subtraction |
| AB aperture blocks | V | V | V | V | V | F030–F033; nested offsets, ordered polarity/inversion; independent spec expansions, original gerbv incomplete |
| SR step-and-repeat | V | V | V | V | V | F035/F036; Y-before-X ordered copies, unit-aware distances; historical identity/transition/EOF forms verified by L020; SR within AB rejected |
| LM/LR/LS transforms | V | V | V | V | V | F033/F034; mirror then rotate then scale, absolute states, region exclusion; enlarging already approximated block boundaries rejected |
| X2/X3 attributes | V | V | V | V | V | F037; typed domains/names/fields, immutable snapshots, inspector; geometry unaffected, no export metadata round-trip promise |
| Image polarity/negative image | Y | V | V | V | V | L022/L023; explicit configured frame required for unbounded IPNEG |
| Legacy/deprecated input handling | Y | V | V | V | V | L001–L026; Chapter8 inventory, context/config limits below; real Worker/configuration checks recorded |
| Multi-file aligned Gerber layer import (M01) | V | V | V | V | P | Approved A001; grouped/per-layer SVG and DXF; mm/in; HATCH odd parity |
| Browser drag-and-drop and `multiple` picker (M01) | Y | Y | P | P | P | Actual DOM drop handlers tested; real in-app multiple picker, controls and Workers verified |
| ZIP archive input (M07) | V | V | V | V | V | Approved A001/M07; bounded ZIP32 |

Parser library packaging is independently tracked in `docs/PARSER_LIBRARY.md` and must pass the `test:parser-package` suite before M02 completion. Drag/drop controls, independent source state and alignment are tracked in `docs/IMPORT_AND_LAYERS.md`.

Reference revision: Ucamco Gerber 2026.05. Make a full command and state-transition checklist as part of M02/M06 using the official specification.

M02 package 0.1.0 passes packed Node ESM/strict declarations and browser-platform bundling plus isolated VM execution. Four hash-verified official Ucamco corpus files pass syntax parsing locally (A_drill_file, sample_macro, SMD_prim_20/21); no broad corpus or geometry claim follows. Syntax draft table is independently specified before implementation and hashed in the manifest. M04 adds recorded authorised in-app browser checks and screenshots; OS file dragging and preference emulation are not claimed.

M04 SVG artwork and closed outlines, mm/in physical dimensions, separate layer groups/colour/opacity and holes pass four independently constructed A001 XML/raster references. Camera invariants, exact coordinate entry and zoom-independent distance are tested. M03 canonical boundaries remain the geometry authority; screenshots are supplemental visual evidence. Advanced apertures still have partial preview support and unsupported geometry fails explicitly.

M05: DXF R2013 outlines and normal solid HATCH pass 24 independent boundary/area/topology/unit/audit cases plus grouped A001. Independent OpenSCAD 2021.01 imports nested outline holes/islands and dimensions; that importer rejects HATCH, which is independently read/audited by ezdxf. No GUI filled-mode claim.

M06 independent references: 22 authored source programmes F020–F041, mathematically derived SVG/DXF and second ezdxf area/bounds calculations, plus gerbv 2.13.0 flat-equivalent renders. Original-source gerbv matches 16 cases; six block/transform/ordered-repeat outputs reject or disagree and are quarantined. Verified scope relies on primary-specification derivations and independently reviewed expansions for those six cases, not a false original-renderer claim. Thermal clipping records bounded approximation; enlarging an already approximated block fails rather than exceeding tolerance. Zero-size C apertures, deprecated macro primitives and unsupported legacy/image instructions remain diagnosed limitations.

Every .gbr in the local hash-verified official Ucamco archive was audited: 11 syntax passes and 11 supported interpretations, with per-file features and diagnostics recorded in tests/compatibility/m06-official-audit.json. This acceptance audit does not independently establish corpus numerical truth or broad compliance.

M07 adds bounded ZIP32 stored/DEFLATE transport, not Excellon or extra Gerber geometry. Attribute classification takes precedence over filename extensions and supports manual override. Approved A001 negative/mixed-unit/duplicate-path archive extension passes; grouped/individual SVG/DXF ZIPs preserve the same resolved geometry and report per-file failures. Malformed or unsupported archives receive explicit diagnostics.

M08 preserves Gerber feature scope while partitioning conservative complete-sequence interactions and adding global tessellation budgets. F042–F044 independently verify sparse circles, concentric holes and ordered bridging. Fresh official local audit explicitly classifies 11 supported programmes without treating support as numerical approval. SVG mm/in hole/island/thermal comparisons pass Chromium, Firefox and Inkscape; DXF passes unrelated ezdxf plus OpenSCAD outline imports. Native GUI filled-HATCH remains unclaimed, OpenSCAD inch inputs need manual scale, and six original gerbv disagreements remain quarantined. See docs/COMPATIBILITY.md for measured limits and exact scope.

M08 legacy follow-up supports the complete Chapter8 command inventory: old G/M controls, image/device/name parameters, coordinate-only MI/SF versus whole-image OF/IR, rectangular holes/fixed rectangle sweeps, macro2/22/6, historical spelling/FS/SR conventions, modalD01, old attributes and future-only aperture replacement. L001–L026 were independently approved before geometry changes, with original-tool disagreements quarantined;49 dedicated tests,26 SVG comparisons and104 unrelated DXF reads pass. IPNEG requires an explicit finite world-mm frame; RS-274-D needs explicitly configured units/format/aperture wheel. Macro reassignment defaults allowed and can be disabled in gerber.config.json. Exact ICAS/sequence/explicit-decimal aliases are compatibility warnings, not valid modern syntax. Unknown geometry-changing commands stay fatal. No broad official corpus numerical conformance claim follows.

Curved rectangle and anisotropic SF sweeps/regions are bounded approximations (centreline1µm plus beam1µm, grid1nm, <=998 sample segments); source/expanded/vertex limits still fail explicitly. Circular wide/overlapping-cap sweeps and enlargement of already approximated aperture blocks remain diagnosed limits. Actual in-app defaults/strict/context Worker and Canvas checks are recorded with hashed screenshots and independent negative-image pixel samples.

Final follow-up: all15gates pass,263unit tests and53dedicatedlegacy tests. Existing completed tags and checkpoints retained; no official-PNG numerical or native-GUI HATCH claim.


Leading empty `*`: supported only as a compatibility exception before the first command, with LEGACY_SYNTAX warning and lossless inert AST entry. It is not valid current syntax (Ucamco2026.05 §3.3 requires non-empty words). Modern-only mode rejects it. Missing comment terminators and empty commands elsewhere remain errors; approved F001 verifies unchanged geometry.

## M11 inspection and physical queries
M11 adds viewer/source queries, not Gerber syntax or exporter coverage. Explicit immutable operand-to-command records retain aperture-definition/attribute/transform snapshots through macros, blocks, repeats, reassignment and image transforms. Resolved connected artwork stays separate from original dark/clear operands; bounds candidates and related operands are labelled, not asserted to be unique contributors. Negative-image background is identified separately.

Item geometry, aperture/source/attributes, overlap cycling, related D-code/net/component operands, snapped points, material-centroid/cross-layer distances, bounded analytic line/arc clearance and named/copyable pins are implemented. D-code lookup is file-local; net/component values require supplied metadata. Clearance includes hole boundaries, exposes combined approximation/grid uncertainty, and labels uncertain contact/overlap conservatively. Limits: 200000 boundary pairs, 2000000 clearance query steps, 20000 snapping edges and 100 pins. Limits fail explicitly or label the unsnapped free point. Existing approved fixtures remain frozen. Scoped production in-app evidence is in tests/e2e/inspection-browser-evidence.json; prior browser receipts stay historical. Guarded verification/completion is recorded in docs/milestones/M11.md.
