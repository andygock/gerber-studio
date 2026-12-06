# Gerber specification coverage

## RS-274X maintenance checklist

Reference: [Ucamco Gerber Layer Format 2026.05](https://www.ucamco.com/files/downloads/file_en/554/gerber-layer-format-specification-revision-2026-05_en.pdf), sections 3-8. Checked items indicate implemented command families within the limits below. The fixture table gives independent evidence. Historical milestone notes describe earlier releases.

- [x] G04 comments, FS coordinate precision, MO units, M02 termination, omitted axes and modal graphics state.
- [x] AD standard C/R/O/P apertures, transparent holes, Dnn selection, D02 move, D03 flash.
- [x] AM parameters, arithmetic, variables, rotation, local exposure and primitives 0/1/4/5/7/20/21.
- [x] D01 draws, G01 lines, G02/G03 arcs, I/J offsets, G75 full circles and rounded coordinates.
- [x] Wide and overlapping-end circular draws.
- [x] G36/G37 regions, multiple contours, cut-ins, islands and holes.
- [x] LP ordered dark/clear operations, LM/LR/LS aperture transforms, nested AB blocks, SR ordered repeats.
- [x] Enlarging approximated macro artwork inside blocks.
- [x] TF/TA/TO/TD file, aperture and object attributes, deletion and inspection.
- [x] G04 #@! attribute comments and UTF-8 text and Unicode escapes in comments and attribute fields.
- [x] Verify .MD5 placement and checksum on interpretation. A stale signature warns and prevents source replay. Ucamco sample_macro.gbr declares 075015E87FCFEF1B0F82B6B1CE7AEF0D, while Python hashlib independently gives 88accc42080c37ea7aeb831d1096012a excluding CR/LF.
- [ ] Audit all standard attribute semantics. Single unedited attributed text layers can replay verified source. Regenerated single layers retain FileFunction, FilePolarity, Part, ProjectId and SameCoordinates. Object associations and combined-layer metadata can be lost.
- [x] Legacy G54/G55/G70/G71/G74/G90/G91, M00/M01, AS/IN/IP/IR/LN/MI/OF/SF, modal draws, older FS/SR forms, rectangular holes and sweeps, macro 2/6/22. IPNEG needs finite configured bounds.
- [x] Default chord tolerance 0.25 µm, legacy centreline and beam sampling 0.1 µm each. Source arc admission is independent.
- [x] Reject proper interior line/arc and arc/arc region crossings with bounded spatial queries. Tangencies and coincident arcs need further validation.
- [ ] Verify coincident points, curved self-intersections, touching contours and cumulative image error within +/-0.5 micrometres.
- [x] Bounded import defaults to 40,000 commands, 40,000 expanded exposures and 4,000,000 geometry vertices. Regenerated Ucamco sample_macro requires 31,804 terminated words.
- [ ] Verify all legal state transitions and numerical output against independent references. Enforce resource limits before expansion.

### Attribute inventory (sections 3.5 and 5)

| Scope | Standard names | Current behaviour |
| --- | --- | --- |
| TF | .Part, .FileFunction, .FilePolarity, .SameCoordinates, .CreationDate, .GenerationSoftware, .ProjectId, .MD5 | Immutable file metadata. FileFunction informs layer classification. FilePolarity describes material meaning and is distinct from IPNEG. |
| TA | .AperFunction, .DrillTolerance, .FlashText | Stored with aperture and region snapshots. |
| TO | .N, .P, .C, .CRot, .CMfr, .CMPN, .CVal, .CMnt, .CFtp, .CPgN, .CPgD, .CHgt, .CLbN, .CLbD, .CSup | Stored with object snapshots. Inspection can query supplied nets and components. |
| User names and TD | User-defined fields in each domain, named or complete deletion | Preserve fields. TD clears current aperture/object state and leaves file attributes intact. |

Generic field storage does not validate every enumerated value or implement assembly, drill or fabrication workflows. The combined snapshot budget is 200,000 entries. AB nesting is limited to 16 levels. Sampled legacy sweeps, anisotropic regions and multi-piece arc draws rebuild at enlarged block scale within the original work limits. Tighter tessellation can exhaust vertex limits sooner. A finite IPNEG frame and source arc deviation are configured independently in gerber.config.ts.

SR inside AB is outside the grammar. RS-274-D, Excellon/XNC and Gerber Job files are separate formats. For each change record physical expectations and fixture hashes before implementation, test interpretation and shared export geometry, then update this checklist and the evidence table.

Gerber export preserves identifiable source D03 reference points and supports explicit points and geometric centroids on edited artwork. Aperture-block flash placement is captured separately from stencil replay metadata. The exporter writes new Gerber aperture definitions and resolved material, including holes, in board coordinates. [Vector interchange](VECTOR_INTERCHANGE.md#gerber-reference-points).

Pick and place import adds a centroid overlay for assembly data. Radius selection queries the existing resolved artwork boundaries. [Import and alignment](IMPORT_AND_LAYERS.md#pick-and-place-centroids)

Mixed stencil units (24 November) resolve percentage and millimetre terms against each aperture's working frame. Pane coverage uses measured output area from the same geometry as preview and export. These application edits add no Gerber syntax or exporter-format support. Independent reference and verification.

DXF Gerber recognition (27 October): exact circle and translated closed-boundary grouping produces standard C apertures, straight outline macros or analytic aperture blocks, with regions for singleton paths. Shared current-geometry export preserves dark/clear depth order; it does not reconstruct original Gerber commands/X2 attributes. Automatic DXF review/import, visible enclosing-frame separation and direct Gerber ZIP are application interchange features, not expanded Gerber input syntax. Independent sample/math/reader evidence and older-reader AB limitations: [DXF_GERBER_REFERENCE.md](DXF_GERBER_REFERENCE.md). Scope and physical-unit rules: [DXF_SIMPLIFICATION.md](DXF_SIMPLIFICATION.md). Existing approved fixtures remain unchanged.

Stencil Stages4–8 (17 October): advanced local grids, explicit copper snapshots, manufacturing profile feedback, portable immutable recipes, reviewed component/package rules and CSV/PDF reports are application features. They introduce no Gerber syntax or source-command reconstruction claim. Supplied .C attributes/manual groups and complete geometry-search evidence remain distinct from inferred package identity. Report PDF contains numerical review data; artwork PDF/Gerber/SVG/DXF/per-layer ZIP still consume canonical geometry. Step-region thickness and wall taper are recorded notes only.  Full contract/limits: [Stencil preparation](STENCIL_PREPARATION.md).

Stencil modifications (17 October): source D03 parameterised sizing/shape overrides replay in original polarity order; resolved edits retain complete physical masks. Home/crown/V/U, exact rounded primitives/fillets, splits and explicit orientation are application edits with self-contained capability-gated recipes. No new Gerber syntax or original-command export fidelity claim.  Limits/contracts: [Stencil preparation](STENCIL_PREPARATION.md).

DXF follow-up (16 October): bounded stored BLOCK/INSERT expansion, static R2013 linework simplification, exact duplicate-edge cleanup and selected straight-polyline exterior reduction are separate CAD workflows. Explicit nested/openings admission feeds canonical material into replacement/library/new layers; SVG strict nesting is unchanged. No Gerber syntax expansion or general DXF/dynamic-object conformance claim. Scope and independently verified synthetic evidence: [DXF_SIMPLIFICATION.md](DXF_SIMPLIFICATION.md).

Browser-local aperture libraries reuse admitted Gerber/DXF/SVG shape readers and canonical matching/replacement. D-code replacement adds D03 origin/transform provenance and ordered flash-operand substitution, including supported repeat/image placement, without new Gerber syntax. D01 sweep/block substitution, negative-image replay, zero-exposure flashes and source replay after incompatible material edits remain unsupported explicitly. Mathematical output references and unrelated DXF evidence: tests/fixtures/aperture-library/manifest.json. This does not promise original-command Gerber round trips or broaden parser/exporter conformance.

M16 stencil resizing/window panes and manufacturability checks operate on resolved opening material; they add no Gerber syntax, source-fidelity or exporter-format claim. Signed offsets/affine scaling/grid clipping share canonical preview/export geometry with explicit approximation and topology admission. Checks have bounded analytic candidate scope, uncertainty and skipped/incomplete reporting. Independent analytical/unrelated DXF evidence: docs/STENCIL_PREPARATION.md.

Precision drawing (M15) creates line/polyline strokes, filled rectangles/circles/regular polygons and ordered clear cuts in the existing world-mm material engine. Saved editable operands and rectangular/polar arrays are application editing features, without additional Gerber interpretation, source-command round trips or exporter conformance claims. Independent analytical, SVG raster and DXF reader evidence supplements scoped tests; approved Gerber fixtures are unchanged. Guide: [DRAWING.md](DRAWING.md).

## Local project persistence (M14)

The versioned `.gerberstudio` archive preserves existing canonical world-mm geometry, holes/contour ownership, source provenance and layer alignment, together with editable replacement bases/recipes. Opening reconstructs bounded syntax state using recorded compatibility settings without reinterpreting saved artwork. File menus and both existing drop areas share atomic project replacement; undo/clipboard/caches are excluded. Schema/resource/version/hash checks and unchanged F004/A001 round trips verify persistence, not additional Gerber interpretation or SVG/DXF/PDF coverage. Format and limits: [PROJECT_FILES.md](PROJECT_FILES.md); scoped verification: M14. No approved fixture or historical milestone tag changes.

## Vector PDF export (M13)

Printing follow-up, 2026-10-13: application main, per-layer and PDF ZIP commands open a native options modal before generation. PDFs are always opaque black regardless of preview colour/opacity. Drawing style defaults to Outline only (no fill), with Filled artwork available. Page/scale/margin/stroke settings are shared with Export settings. Cancel/Escape starts no work; native form constraints precede exporter resource checks.  Original M13 receipt, tag and standalone colour-capable exporter remain historical/unchanged; the geometry/curve algorithm is unaffected. The original milestone scope below describes its earlier verification.

PDF consumes current canonical contours directly, including copied/edited artwork; it adds no Gerber syntax or interpretation support. Main and layer-manager exports share artwork/outlines, layer colours/opacity or opaque black, physical mm margin/stroke, artwork/A4/A3 pages, orientation and actual/explicit labelled-fit settings. Individual/grouped binary PDF ZIPs retain visibility accounting and reports. Single and batch PDF generation run locally in cancellable Workers.

Independently verified scope: F004 holes, F006 inch-derived circle, A001 separate aligned layers/opacity, F014 nested island, negative-coordinate touching square holes, CW/CCW/major sectors, physical page boxes, outline stroke and labelled-fit matrices. Five unrelated ReportLab/Poppler raster comparisons and twelve pypdf vector/page cases are separate from the seven actual native PDF/ZIP download readbacks.  Guarded completion status is recorded in M13; no broad PDF renderer, physical-printer or optional PDF-layer interoperability claim.

PDF circular curves are cubic approximations with an additional 0.0001 mm world-space radial error budget; canonical geometry's existing uncertainty remains additive. Lines retain physical coordinates; cardinal splits keep curves inside analytic bounds. PDF page placement translates the common world origin for output and does not re-align source layers. Viewer print preferences request no scaling, but users must select Actual size/100% when printing at 1:1. Limits: 32 layers, 100000 contours, 200000 line/cubic segments, 8 MB/PDF and 5080 mm/page side; ZIP aggregate limit remains 32 MB. Unsupported precision/page/resource ranges fail explicitly.

## General DXF pattern replacement (M12)

General artwork editing supports local ASCII model-space CIRCLE/closed2D LWPOLYLINE boundaries (including bulges), explicitmm/in unit/layer confirmation, nested holes/islands,1:1 rigid centre/origin/anchor/two-point alignment, offsets/rotation/explicitXreflection, matched-set placement/symmetry overrides, selected-item or explicitrectangular removal, canonical preview/result and reversible named operations. Unsupported selected entities, open/crossing/touching boundaries, fitted/3D/width/extrusion geometry and bounded-resource excess fail explicitly. No generalDXFentity coverage, automatic scaling, Gerber rewrite or manufacturing-toolpath claim follows.

S001 independent algebra/ezdxfsource/AUDIT/checksums, focused geometry/Worker/DOM tests and production in-app picker/preview/apply/toggle/adjust/undo/redo/nativeexport readback establish this scope. Shared resolved geometry powers preview/SVG/DXF. Minimum-web diagnostics measure bounded boundary separation with uncertainty; arbitrary narrow necks within one boundary need separate review. Patterns are local/session edits; reusable libraries remain future work. Gerber interpretation/standalone-parser coverage is unchanged.

Contour compatibility parity (2026-10-13): primitive4 macro outlines diagnose and remove the same exact zero-length/reversed linear identities as G36/G37, after checking original explicit closure and before topology validation. Regions also cancel exact circular retrace pairs with reversed source endpoints, identical exact source centres, opposite interpolation directions and exactly equal source radii. Full-circle midpoints and cyclic pairs are rolled back completely; source current point is retained. Fuzzy reconstructions, different-centre lenses, same-direction circles and real cut-in holes are preserved. Strict mode retains the specification rejection. Empty, crossing, overlapping or open outlines still fail. These diagnosed identities do not expand general curved-contour self-intersection validation or change tolerances.

Region compatibility correction (2026-10-13): default legacy mode diagnoses and removes exact zero-displacement linear draws and immediately reversed linear edge pairs, including cyclic pairs at a closed contour's seam. These instructions contribute no material. Strict mode retains their rejection. Explicit source closure is checked before seam simplification, source current position is retained, and the remaining contour still undergoes crossing/overlap/cut-in validation. These are non-standard compatibility exceptions, not relaxed geometric tolerances or acceptance of general invalid contours. Macro outlines now share this linear identity policy.

Integrity review (2026-10-13): G36/G37 contours must close explicitly at G37 or a subsequent D02, using exact bounded decimal source positions through incremental moves and inch conversion. Each completed Gerber contour is filled separately and their material union retains dark/clear ordering and transforms. Source lines and macro primitive4 outlines reject crossings, zero-length draws, partial overlaps and invalid cut-in structures before filling; comprehensive analytic arc/line and arc/arc self-intersection validation remains incomplete. Zero source-arc deviation requires exact equality of squared radii; fuzzy-arc fitting uses local coordinates, with the source-mm budget evaluated before legacy SF. Local integer clipping and exact near-threshold area decisions preserve translation stability; path/aggregate budgets fail before excess allocation. Independent mathematical/gerbv regressions supplement frozen references without broadening their approval or claiming full image-processing conformance.

Non-canonical coordinate-word ordering: default legacy mode recognises unambiguous unique X/Y/I/J permutations with FIELD_ORDER warnings, preserving lexical values and source spans. G prefixes and final D operations retain their ordering requirements; modern-only mode, duplicate/invalid offsets and unknown instructions remain strict. Independent syntax tables plus unrelated gerbv canonical/permuted F001/F008 equality establish compatibility; approved F001/F008 geometry remains unchanged. This is a parser compatibility exception, not expanded geometry-family support or normative modern syntax.

Legacy G74 boundary recovery is explicitly non-standard: eligible ≤90° centres are preferred; only if none exists can default legacy mode admit excess up to atan(maxArcDeviationMm/radius), capped at 1°. Exact endpoints/traversal remain intact and ARC_QUADRANT_ROUNDING is visible. Zero source budget and modern-only mode disable recovery. Independent F051/F052 cover CW/CCW 10 nm tangential perturbations with original/control gerbv evidence; larger quadrant errors remain fatal. These compatibility fixtures do not expand normative G74 conformance.

Arc-deviation follow-up: source start/end radii may differ within the configurable physical `maxArcDeviationMm` admission budget (default 0.005 mm). Exact endpoint-preserving circular pieces are checked against the complete source radial band; major rounded arcs are split into quadrant-sized pieces. Strokes and regions share that reconstruction, so preview/SVG/DXF retain consistent endpoints. Independently approved F047–F050 cover quarter/major/region/inch sources, with unrelated ezdxf construction/audit and gerbv visual checks. This project budget is not a normative Gerber validity limit. The existing 0.005 mm downstream Boolean approximation scope remains unchanged; full ±0.5 µm image-processing conformance is not claimed. Unstable/nonsensical centres, budget overflow and unsupported strokes remain fatal, with measured deviation and sweep diagnostics.

Expanded exposure limits default to 40,000 and can be adjusted through `maxExpandedExposures` in `gerber.config.ts` or standalone interpreter options. Layer totals, aperture frames, repeat expansion and final geometry resolution enforce this setting. Other source/command, macro and vertex budgets remain separate; this change does not expand syntax or geometry-family support.

## Geometry selection and matching

Navigation follow-up (2026-10-14): selection modifiers now follow the active browser control profile (AutoCAD additive/Shift-remove by default; Fusion/SOLIDWORKS Ctrl-toggle; Altium Shift-toggle). Left-to-right Window requires containment; right-to-left Crossing checks actual line/arc material and holes using independently specified analytic queries and bounded work. This changes viewer query/interaction behaviour only, with no new Gerber interpretation or exporter conformance. Sources, adaptations and browser constraints: docs/NAVIGATION_PROFILES.md.

M10 implements geometry-based selection of connected resolved material, retaining holes/islands and treating disconnected aperture pieces as separate items. Click/marquee, Shift-add, Ctrl-toggle and keyboard selection search the active layer at arbitrary rotations, without aperture-ID/type/metadata matching. Complete boundary/hole verification, symmetry deduplication, shared-item occurrences and cancellation are independently exercised by approved F045/F046, focused regressions and actual production in-app Worker evidence. All14M10verification gates pass; Git completion is tracked in the M10 report. This changes no Gerber interpretation or SVG/DXF geometry coverage and adds no modification/export mode.

Limits:10000connected items/layer,2–64items/pattern,10000results,100000correspondences,5million work steps and15s/search. Limits produce explicit incomplete states. Existing approximation uncertainty is conservatively document-wide; tight requested tolerances produce unverified comparisons rather than incorrect success. Source scaling/reflection and automatic component identity are outside matching scope. Source formatFS36 coordinate quantisation is1nm, distinct from the default5µm matching tolerance.

The table records actual stage coverage. M01/M02 support disjoint circle/rectangle flashes and circular-aperture G01 strokes, independently checked against approved F001–F003/F005/F006/A001. M03 adds bounded arcs, regions and ordered Boolean resolution; M04 verifies their shared contour-based preview plus interactive controls. Point contacts between sibling outer contours, same-parent hole contours, and owned holes meeting sibling outer parents are supported. Other ancestry/contact groups remain explicit failures.

Point-contact follow-up (2026-10-12): final strictly simple loops may share vertices within a same-parent hole family, or a sibling outer family with any number of holes directly owned by those participating outers. Loops, material interiors and holes remain separate; no artificial bridge/gap is added. Immutable authoritative contour-parent indices survive partition assembly and Worker transfer so shared contact vertices cannot assign holes to neighbouring items. Document hit testing uses these owners to exclude shared hole vertices rather than toggling them back into material; sibling material contacts remain material. Legacy manually authored documents without metadata retain the previous containment/parity fallbacks. Approved F053–F068 cover squares, rings, nested islands/holes, two/three holes at one point, holes with different sibling outer owners, ordered cuts/bridges, translated contacts at both reported private-file coordinates and inches. F056's frozen historical rejection flag is not current coverage. SVG artwork in mm/in matches 32 independent mathematical rasters/dimensions; DXF outlines and odd-parity HATCH closed boundaries/areas/units pass 64 unrelated ezdxf readbacks and zero-error/fix AUDITs. A circular touching-hole analytical regression retains its exact circle and area. Contacts spanning unsupported ancestry and repeated vertices within one contour still fail with physical coordinates and all participants. This adds no general unsafe preview fallback or tolerance repair; native CAD filled-HATCH interoperability is not claimed.

Status codes: `N` not implemented; `P` partial; `Y` fully implemented for documented scope; `V` independently verified; `X` deliberately unsupported. `V` requires approved reference fixtures and passing tests.

| Feature | Parse | Interpret | Preview | SVG | DXF | Independent fixtures |
| --- | --- | --- | --- | --- | --- | --- |
| FS format and zero suppression | Y | Y | P | P | P | Approved FS26 seeds; other widths/trailing/incremental have draft syntax regressions |
| MO mm/in | V | V | V | V | V | Approved F001–F006 |
| D01/D02/D03 | V | V | V | V | V | Approved F001–F003 |
| G01 linear interpolation | V | V | V | V | V | Approved F003/L011; solid C and deprecated solid R sweeps |
| G02/G03 arcs and I/J | Y | V | V | V | V | F008–F010/F017; G74/G75; analytic wide and overlapping-cap sweeps (parser-contract tests) |
| G36/G37 regions | Y | V | V | V | V | F004/F013/F014/F016; closed lines/arcs, holes and islands |
| AD circle/rectangle/obround/polygon | V | V | V | V | V | F027–F029/F039–F041; zero C/no-artwork and contained circular/rectangular holes; D01 solid C/R |
| AM macro primitives/variables | V | V | V | V | V | F020–F026/F038; codes 1/2/20/21/22/4/5/6/7, arithmetic, local exposure; configurable reassignment; L001/L015–L019 |
| LP dark/clear polarity | Y | V | V | V | V | F004/F011–F015/F018; per-layer ordered union/subtraction |
| AB aperture blocks | V | V | V | V | V | F030–F033; nested offsets, ordered polarity/inversion; independent spec expansions, original gerbv incomplete |
| SR step-and-repeat | V | V | V | V | V | F035/F036; Y-before-X ordered copies, unit-aware distances; historical identity/transition/EOF forms verified by L020; SR within AB rejected |
| LM/LR/LS transforms | V | V | V | V | V | F033/F034; mirror then rotate then scale, absolute states, region exclusion; macro boundaries rebuilt on enlargement (advanced tests), other approximations require a reconstruction recipe |
| X2/X3 attributes | V | V | V | V | V | F037; typed domains/names/fields, shared immutable snapshots and inspector. Distinct aperture and object snapshots have a combined 200,000-entry budget per layer. Geometry is unaffected; artwork export does not promise metadata round-tripping. |
| Image polarity/negative image | Y | V | V | V | V | L022/L023; explicit configured frame required for unbounded IPNEG |
| Legacy/deprecated input handling | Y | V | V | V | V | L001–L026; Chapter8 inventory, context/config limits below; real Worker/configuration checks recorded |
| Multi-file aligned Gerber layer import (M01) | V | V | V | V | P | Approved A001; grouped/per-layer SVG and DXF; mm/in; HATCH odd parity |
| Browser drag-and-drop and `multiple` picker (M01) | Y | Y | P | P | P | Actual DOM drop handlers tested; real in-app multiple picker, controls and Workers verified |
| ZIP archive input (M07) | V | V | V | V | V | Approved A001/M07; bounded ZIP32 |

For legacy stencil drawings, top-level dark linear D01 draws with a zero-diameter circular aperture appear as one-CSS-pixel preview guides in positive images. Fit includes these paths and preserves source move gaps. The paths have zero material area and are excluded from material queries and artwork exports. Zero-width flashes, clear draws, arcs and draws inside aperture and repeat blocks retain their existing interpretation. See [reference evidence](reference-fixtures/PREVIEW-ZERO-WIDTH-FRAME.md).

Parser library packaging is independently tracked in `docs/PARSER_LIBRARY.md` and must pass the `test:parser-package` suite before M02 completion. Drag/drop controls, independent source state and alignment are tracked in `docs/IMPORT_AND_LAYERS.md`.

Reference revision: Ucamco Gerber 2026.05. Make a full command and state-transition checklist as part of M02/M06 using the official specification.

M02 package 0.1.0 passes packed Node ESM/strict declarations and browser-platform bundling plus isolated VM execution. Four hash-verified official Ucamco corpus files pass syntax parsing locally (A_drill_file, sample_macro, SMD_prim_20/21); no broad corpus or geometry claim follows. Syntax draft table is independently specified before implementation and hashed in the manifest. M04 adds recorded authorised in-app browser checks and screenshots; OS file dragging and preference emulation are not claimed.

M04 SVG artwork and closed outlines, mm/in physical dimensions, separate layer groups/colour/opacity and holes pass four independently constructed A001 XML/raster references. Camera invariants, exact coordinate entry and zoom-independent distance are tested. M03 canonical boundaries remain the geometry authority; screenshots are supplemental visual evidence. Advanced apertures still have partial preview support and unsupported geometry fails explicitly.

M05: DXF R2013 outlines and normal solid HATCH pass 24 independent boundary/area/topology/unit/audit cases plus grouped A001. Independent OpenSCAD 2021.01 imports nested outline holes/islands and dimensions; that importer rejects HATCH, which is independently read/audited by ezdxf. No GUI filled-mode claim.

M06 independent references: 22 authored source programmes F020–F041, mathematically derived SVG/DXF and second ezdxf area/bounds calculations, plus gerbv 2.13.0 flat-equivalent renders. Original-source gerbv matches 16 cases; six block/transform/ordered-repeat outputs reject or disagree and are quarantined. Verified scope relies on primary-specification derivations and independently reviewed expansions for those six cases, not a false original-renderer claim. Thermal clipping records bounded approximation; enlarging an already approximated block fails rather than exceeding tolerance. Zero-size C apertures, deprecated macro primitives and unsupported legacy/image instructions remain diagnosed limitations.

The historical acceptance audit used a hash-verified Ucamco archive and recorded 11 syntax passes and 11 supported interpretations. See the [independent review](reference-fixtures/M06-REVIEW.md) for the scope of this evidence.

M07 adds bounded ZIP32 stored/DEFLATE transport, not Excellon or extra Gerber geometry. Attribute classification takes precedence over filename extensions and supports manual override. Approved A001 negative/mixed-unit/duplicate-path archive extension passes; grouped/individual SVG/DXF ZIPs preserve the same resolved geometry and report per-file failures. Malformed or unsupported archives receive explicit diagnostics.

M08 preserves Gerber feature scope while partitioning conservative complete-sequence interactions and adding global tessellation budgets. F042–F044 independently verify sparse circles, concentric holes and ordered bridging. Fresh official local audit explicitly classifies 11 supported programmes without treating support as numerical approval. SVG mm/in hole/island/thermal comparisons pass Chromium, Firefox and Inkscape; DXF passes unrelated ezdxf plus OpenSCAD outline imports. Native GUI filled-HATCH remains unclaimed, OpenSCAD inch inputs need manual scale, and six original gerbv disagreements remain quarantined. See docs/COMPATIBILITY.md for measured limits and exact scope.

M08 legacy follow-up supports the complete Chapter8 command inventory: old G/M controls, image/device/name parameters, coordinate-only MI/SF versus whole-image OF/IR, rectangular holes/fixed rectangle sweeps, macro2/22/6, historical spelling/FS/SR conventions, modalD01, old attributes and future-only aperture replacement. L001–L026 were independently approved before geometry changes, with original-tool disagreements quarantined;49 dedicated tests,26 SVG comparisons and104 unrelated DXF reads pass. IPNEG requires an explicit finite world-mm frame; RS-274-D needs explicitly configured units/format/aperture wheel. Macro reassignment defaults allowed and can be disabled in gerber.config.ts. Exact ICAS/sequence/explicit-decimal aliases are compatibility warnings, not valid modern syntax. Unknown geometry-changing commands stay fatal. No broad official corpus numerical conformance claim follows.

Curved rectangle and anisotropic SF sweeps/regions are bounded approximations (centreline1µm plus beam1µm, grid1nm, <=998 sample segments); source/expanded/vertex limits still fail explicitly. Circular wide/overlapping-cap sweeps and enlargement of already approximated aperture blocks remain diagnosed limits. Actual in-app defaults/strict/context Worker and Canvas checks are recorded with hashed screenshots and independent negative-image pixel samples.

Final follow-up: all15gates pass,263unit tests and53dedicatedlegacy tests. Existing completed tags and checkpoints retained; no official-PNG numerical or native-GUI HATCH claim.


Leading empty `*`: supported only as a compatibility exception before the first command, with LEGACY_SYNTAX warning and lossless inert AST entry. It is not valid current syntax (Ucamco2026.05 §3.3 requires non-empty words). Modern-only mode rejects it. Missing comment terminators and empty commands elsewhere remain errors; approved F001 verifies unchanged geometry.

## M11 inspection and physical queries
M11 adds viewer/source queries, not Gerber syntax or exporter coverage. Explicit immutable operand-to-command records retain aperture-definition/attribute/transform snapshots through macros, blocks, repeats, reassignment and image transforms. Resolved connected artwork stays separate from original dark/clear operands; bounds candidates and related operands are labelled, not asserted to be unique contributors. Negative-image background is identified separately.

Item geometry, aperture/source/attributes, overlap cycling, related D-code/net/component operands, snapped points, material-centroid/cross-layer distances, bounded analytic line/arc clearance and named/copyable pins are implemented. D-code lookup is file-local; net/component values require supplied metadata. Clearance includes hole boundaries, exposes combined approximation/grid uncertainty, and labels uncertain contact/overlap conservatively. Limits: 200000 boundary pairs, 2000000 clearance query steps, 20000 snapping edges and 100 pins. Limits fail explicitly or label the unsnapped free point. Existing approved fixtures remain frozen.  

## Resolved artwork editing follow-up - 2026-10-12

The separately authorised follow-up adds dense match-table multi-selection and session-local copy/cut/paste/new-layer/copy-to-new/move-to-new operations on complete resolved material items. Holes and physical coordinates remain authoritative; pasted material uses the existing bounded union resolver and accumulates approximation budgets conservatively. Preview, SVG/DXF and ZIP exports share the edited canonical document. Exact subset and independently specified F004/F014/F019 expectations pass, with native F004 pasted SVG/DXF independently checked. Original Gerber text is retained as historical input, edited source-operation overlays are cleared and no modified Gerber export or OS clipboard artwork format is supplied. No new Gerber syntax support or full native CAD HATCH conformance claim follows. 

## Matching and edit-history refinements - 2026-10-12

Single-item searches now accompany existing multi-item arrangements: 1–64 selected resolved material items, arbitrary rotation/translation, complete boundary/hole verification and explicit approximation uncertainty/work/time limits. Unchanged approved F045/F046 independently exercise single rotated shapes as well as arrangements; asymmetric hole and reflected-shape analytical regressions pass. This changes matching/query support, not Gerber interpretation or export geometry. Session edit undo/redo retains up to 100 geometry/layer transactions and restores move destinations/source material atomically. Dense Items/Matches tables, non-selectable text, linked hover, contrasting selection brackets/fill and shared visual legend are verified through the production in-app browser.  Existing parser, approved artwork and exporter receipts remain historical and unchanged.

## CAD controls follow-up - 2026-10-14

D-code definitions/source-operation highlights are provenance queries, not claims of unique resolved-material attribution; original AD/AB definitions remain inspectable after edits. Delete and offset/centre-align move complete resolved items with holes, publishing shared canonical geometry and undo. A/B comparison subtracts current world-mm material in both directions, so holes and partial overlaps remain visible; existing Boolean grid/approximation budgets apply and the report labels boundary uncertainty. No automatic registration, source-command rewrite, new Gerber syntax support or sub-tolerance identity claim. Independent pre-implementation maths: docs/CAD_OPERATIONS_REFERENCE.md.

## Resolved Gerber output — 2026-10-14

Current edited canonical contours export as FS66 mm G75 regions with explicit dark/clear topology. Combined visible layers become one unioned image; individual ZIP files retain layer separation. This is artwork equivalence, not source apertures/commands/X2 metadata preservation. Unrelated reader/raster checks cover approved circle, square hole and inch circle; no broad output conformance claim. Limits: docs/VECTOR_INTERCHANGE.md.

## SVG input — 14 October 2026

Filled SVG imports into aligned layer and replacement flows with explicit source-format persistence. SVG units/viewBox/transforms/fill rules and bounded curve sampling are separate from Gerber conformance. Unsupported content fails explicitly; analytical and unrelated raster evidence covers the documented bounded subset in docs/VECTOR_INTERCHANGE.md. No Gerber interpretation support is expanded.

## Gerber replacement source — 14 October 2026

The normal interpreter now admits Gerber into pattern replacement without expanding Gerber geometry support. Resolved source units/holes and recorded compatibility settings remain authoritative; unknown geometry/errors/empty input fail before replacement. Approved F004/F006 plus actual saved-project/Worker/native-download checks verify the bounded adapter. SVG curve approximation and Gerber output scope remain separately documented in docs/VECTOR_INTERCHANGE.md.

## Drafting queries and reference placement — 15 October 2026

UCS entry/display, world-mm reference move/copy/paste, running snap filters and one-point/procedural overrides are viewer/editing features, with no additional Gerber syntax/interpretation or exporter conformance claim. Shared canonical material/hole geometry remains authoritative. Snaps query exact line/circular boundaries or existing admitted approximations, with explicit query limits; native ellipse/spline/block/text/3D entities remain outside the material model. Contracts and tests: docs/DRAFTING.md.

CAD interaction corrections (15 October): Tab/deduplicated snap candidates, feature markers, one-point NONE, UCS visual grid, consistent clipboard reference prompts, repeated COPY and command/keyboard corrections remain viewer/edit operations. They do not expand Gerber syntax, source fidelity or exporter conformance; current canonical world-mm material/holes and existing approximation budgets remain authoritative. 


## Stencil workflow UX — 17 October 2026

Contextual stencil views, cancellable live previews, cache-separated profile feedback, immutable operation-stack entry, visual recipe navigation and docked findings/assignments are interaction changes. Routine controls no longer use native disclosure; only raw diagnostic parameter/threshold snapshots remain expandable. The duplicate legacy editor UI was removed while historical project replay remains supported. No additional Gerber syntax, geometry, fixture approval or exporter conformance is claimed. Geometry ownership, source ambiguity refusals and canonical world-mm/hole contracts remain authoritative. 

## Gerber 2026.05 implementation checklist

Baseline 540ffdd. Reference is the local Ucamco May 2026 PDF. See docs/SPEC_COVERAGE.md and docs/REFERENCE_FIXTURES.md for inherited coverage. Checkboxes require evidence. Unchecked clauses remain open for exhaustive verification. RS-274-D, XNC and Job are excluded.

### Stage log

- [x] 1. Index specification sections and identify inherited gaps. No product tests for this documentation stage.
- [ ] 2. Carry aperture and object snapshots through edits and project persistence.
- [ ] 3. Verify modern and deprecated syntax and state.
- [ ] 4. Verify geometry and cumulative accuracy.
- [ ] 5. Validate attributes and manufacturing sets.
- [ ] 6. Regenerate and verify X1 and X2.

### Clause audit

For each section verify syntax, diagnostics, resolved image, edit persistence and output where applicable. Record independent evidence before marking complete.

- [ ] 2.1 File Structure (p. 11)
- [ ] 2.2 Apertures (p. 11)
- [ ] 2.3 Graphical objects (p. 12)
- [ ] 2.4 Blocks (p. 15)
- [ ] 2.5 Attributes (p. 15)
- [ ] 2.6 Operations (D01, D02, D03) (p. 16)
- [ ] 2.7 Graphics State (p. 16)
- [ ] 2.8 Commands Overview (p. 19)
- [ ] 2.9 Processing a Gerber File (p. 20)
- [ ] 2.10 Glossary (p. 22)
- [ ] 2.11 Annotated Example Files (p. 25)
- [ ] 2.12 Conformance (p. 31)
- [ ] 3.1 Character Set (p. 32)
- [ ] 3.2 Formal Grammar (p. 32)
- [ ] 3.3 Commands (p. 34)
- [ ] 3.4 Data Types (p. 36)
- [ ] 3.5 Grammar of the Gerber Layer Format (p. 38)
- [ ] 3.6 File Extension, MIME Type and UTI (p. 45)
- [ ] 4.1 Comment (G04) (p. 46)
- [ ] 4.2 Coordinate Commands (p. 47)
- [ ] 4.3 Aperture Definition (AD) (p. 50)
- [ ] 4.4 Standard Aperture Templates (p. 52)
- [ ] 4.5 Aperture Macro (AM) (p. 58)
- [ ] 4.6 Set Current Aperture (Dnn) (p. 79)
- [ ] 4.7 Plot State Commands (G01,G02,G03,G75) (p. 80)
- [ ] 4.8 Operations (D01/D02/D03) (p. 86)
- [ ] 4.9 Aperture Transformations (LP, LM, LR, LS) (p. 90)
- [ ] 4.10 Region Statement (G36/G37) (p. 96)
- [ ] 4.11 Block Aperture (AB) (p. 120)
- [ ] 4.12 Step and Repeat (SR) (p. 126)
- [ ] 4.13 End-of-file (M02) (p. 130)
- [ ] 4.14 Numerical Accuracy (p. 131)
- [ ] 5.1 Attributes Overview (p. 133)
- [ ] 5.2 File Attributes (TF) (p. 136)
- [ ] 5.3 Aperture Attributes (TA) (p. 136)
- [ ] 5.4 Object Attributes (TO) (p. 137)
- [ ] 5.5 Delete Attribute (TD) (p. 138)
- [ ] 5.6 Standard Attributes (p. 139)
- [ ] 5.7 Text in the Image (p. 168)
- [ ] 5.8 Examples (p. 169)
- [ ] 6.1 Structure (p. 171)
- [ ] 6.2 Mandatory Attributes (p. 171)
- [ ] 6.3 Alignment (p. 171)
- [ ] 6.4 Pads (p. 171)
- [ ] 6.5 The Profile (p. 171)
- [ ] 6.6 Drill/rout files (p. 172)
- [ ] 6.7 Drawings and Data (p. 176)
- [ ] 6.8 The CAD Netlist (p. 177)
- [ ] 6.9 Component Data (p. 179)
- [ ] 7.1 Errors (p. 182)
- [ ] 7.2 Bad Practices (p. 184)
- [ ] 8.1 Deprecated Commands (p. 186)
- [ ] 8.2 Deprecated Command Options (p. 200)
- [ ] 8.3 Deprecated Syntax Variations (p. 206)
- [ ] 8.4 Deprecated Attribute Values (p. 207)
- [ ] 8.5 Standard Gerber (RS-274-D) (p. 208)

- [x] Stage 2 pad milestone. Optional anchor snapshots survive subset edits, transforms and project admission. Distinct pin regression passed in project.test.ts. Conflicting coincident candidates are discarded. General split/merge provenance remains open.

- [x] Stage 3 name grammar and TD arity, including structured comments. Rebuilt stale dist with pnpm test:parser-package (passed), then 61 legacy tests passed. Exhaustive transition audit open.

- [x] Stage 4 repeated annulus accuracy fixture registered. 56 region and arc tests passed. General error bounds and degenerate topology audit remain open.

- [x] Stage 5 scope and value warnings plus separate fabrication metadata validator. Interpreter build and six attribute tests passed after fixing duplicate imports. Physical alignment, netlist and component consistency remain open.

- [x] Stage 6 X1/X2 selection for direct and ZIP output. Moved pad project regression verifies identical re-imported contours and distinct pin/net pairs. Typecheck, lint and focused tests passed. General metadata loss warning only.
