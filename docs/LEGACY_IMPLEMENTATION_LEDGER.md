# Legacy Gerber implementation and recovery ledger

**Last updated:** 2026-10-11 (Australia/Sydney)
**State:** COMPLETED; all fifteen follow-up gates passed
**Checkout:** S:/www.temp/gerber-studio — one checkout, one writing agent, no worktrees
**Branch:** main (milestone/M08 checkpoint history retained)
**Completed baseline:** bd951d3 on main, annotated milestone/M08
**Active plan:** docs/milestones/M08-LEGACY.md

## User requirements

- Support all legacy/deprecated Gerber syntax, including geometry-changing semantics rather than silently dropping commands.
- Macro-variable reassignment must be configurable in a file and **allowed by default**.
- Preserve separate buildable checkpoint commits. Do not squash/rewrite existing commits or move completed milestone tags.
- Keep this ledger current so work can resume after a crash. Update on significant discoveries and every checkpoint/stopping point.
- Do not launch LibreCAD. Necessary local in-app browser checks and independently evidenced fixture approval have standing authorisation.

## Crash recovery: start here

1. Read AGENTS.md, docs/PROGRESS.md, this ledger and docs/milestones/M08-LEGACY.md.
2. Inspect `git status --short --branch`, `git log -8 --oneline` and the annotated milestone/M08 tag. Preserve unrelated changes.
3. Continue on milestone/M08. This is a follow-up to the completed milestone, not M09 release work.
4. Inspect scripts/reference/legacy-fixtures.py and tests/fixtures/legacy. They contain26 approved, hash-frozen independent references. Their truth predates geometry implementation; approval/quarantines are recorded in legacy/review.json.
5. Keep external-renderer disagreements quarantined. Approved flat equivalents and mathematical references are frozen; do not rebaseline against production.
6. Implementation checkpoints now exist for parser, config/reassignment, aperture geometry and image/state semantics. Review the newest evidence/checkpoint below; preserve every commit and keep unsupported geometry fatal.
7. Refresh source-fingerprinted browser/tool evidence and run all existing M08 follow-up gates plus a new dedicated legacy suite. Use scripts/verify-milestone-follow-up.ts so completed tags stay unchanged; fast-forward main only after successful verification.

**Immediate next action:** Requested work is finished. Read the completion receipt and future-work section when resuming new work. Preserve all checkpoints and existing tags; no source implementation remains in this follow-up.

## Files already created/changed

| File | Purpose/status |
| --- | --- |
| docs/milestones/M08-LEGACY.md | Living follow-up ExecPlan; implementation complete, verification in progress. |
| docs/PROGRESS.md | Marks active legacy follow-up and ordinary milestone branch. |
| scripts/reference/legacy-fixtures.py | Independent authoring/calculation/ezdxf/gerbv generator, no production imports; refuses overwriting registered references. |
| tests/fixtures/legacy/l001–l026.* | Approved sources, analytical facts/SVG, unrelated DXF where exact contours are available, gerbv originals/flat variants and logs. |
| tests/fixtures/legacy/viewer-review.json | External run results, acquisition statuses remain historical REVIEW_PENDING; final approval is separate legacy/review.json. Exit code zero alone is never approval. |
| artifacts/spec.txt | Ignored local extracted primary Ucamco specification, revision 2026.05. |
| artifacts/inspect-pasted-gerber.ts | Ignored diagnostic script for the user's private supplied board. |
| artifacts/pasted-paste-compatible.gbr | Ignored diagnostic normalisation copy; original private attachment untouched. |

Keep the private supplied board outside Git. It is a local end-to-end example, not an automatically approved release golden.

## Primary sources and inventory

Primary specification: Ucamco Gerber Layer Format 2026.05, local verified PDF/extracted text. Public source: https://www.ucamco.com/files/downloads/file_en/554/gerber-layer-format-specification-revision-2026-05_en.pdf . The read-only independent audit was performed by legacy_spec_inventory; it changed no files. Lines below refer to artifacts/spec.txt.

| Feature to implement/check | Required semantics | Primary lines | Status |
| --- | --- | --- | --- |
| G54 | Optional aperture-selection prefix; no geometry effect. | 6868–6870 | Implemented; verified by legacy suite |
| G55 | Optional flash prefix; no geometry effect. | 6872–6874 | Implemented; verified by legacy suite |
| G70 / G71 | Inch / mm unit state; dimensions/coordinates must retain physical meaning. | 6876–6879 | Implemented; verified by legacy suite |
| G90 / G91 | Absolute / incremental coordinate state. | 6881–6885 | Implemented; verified by legacy suite |
| G74 | Existing partial support; quarter-arcs, least-residual centre choice, coincident endpoints mean 0 degrees rather than 360. | 7266–7440 | Corrected; least-residual/zero-degree semantics |
| M00 / M01 | M00 ends like M02; M01 is optional stop with no image effect. | 6892–6899 | Implemented; verified by legacy suite |
| ASAXBY / ASAYBX | Output-device axis mapping only; **no change to computer-to-computer data-axis artwork**. Preserve metadata/warning. | 6944–6976 | Implemented; verified by legacy suite |
| IN / LN | Image/section names; metadata only, no geometry effect. IN once initially; LN may recur. | 6985–7013,7096–7125 | Implemented; verified by legacy suite |
| IPPOS / IPNEG | Whole-image positive/complement polarity. NEG initially dark infinite background, dark/clear effects toggle; first graphical object must be dark. | 7016–7051 | Implemented; explicit finite export frame required |
| IR0/90/180/270 | Rotate **all** image objects counterclockwise around origin, including apertures. | 7058–7088 | Implemented; verified by legacy suite |
| MI A/B | Mirror coordinate data only, not aperture dimensions/local geometry or SR distances. | 7127–7169 | Implemented; verified by legacy suite |
| SF A/B | Independently scale coordinate data only; apertures/SR distances unchanged. Factors 0.0001–999.99999. | 7219–7258 | Implemented; verified by legacy suite |
| OF A/B | Whole-image translation in source units; omitted axes zero; offsets at most ±99999.99999. | 7177–7210 | Implemented; verified by legacy suite |
| Transform ordering | MI → SF → OF → IR → AS, independent of textual order. AS remains device metadata for exchanged image geometry. | 6944–6951 and repeated command sections | Implemented; verified by legacy suite |
| Trailing zeros / incremental FS / older precision | Already partly supported; independently verify physical coordinates and changing modal state. | 7448–7506 | Verified numeric compatibility; source limits retained |
| Rectangular standard-aperture holes | Extra width/height modifiers for C/R/O/P; positive contained hole, not rotated by polygon's primitive rotation modifier. Confirm loaded-transform interactions independently. | 7508–7548 | Implemented; verified by legacy suite |
| Solid rectangular-aperture D01 | Fixed aperture orientation, not aligned to stroke direction. Support linear and arc sweeps. | 7550–7576 | Implemented; verified by legacy suite |
| Macro primitive 2 | Identical to vector line code 20. | 7578–7581 | Implemented; verified by legacy suite |
| Macro primitive 22 | Lower-left rectangle, then rotation about macro origin. | 7582–7614 | Implemented; verified by legacy suite |
| Macro primitive 6 | Exposed moire: concentric rings, possible final disc, crosshairs, rotation about macro origin; zero suppresses components. | 7618–7672 | Implemented; verified by legacy suite |
| Combined G01/G02/G03 and D01 | Change state before same-word coordinates; already partly supported. | 7680–7694 | Verified |
| Modal D01 | Only D01 persists; after D02/D03/aperture selection bare coordinate operation is undefined. Current interpreter appears too permissive here; review before changing tests. | 7696–7719 | Corrected; only D01 is modal |
| Historical G spelling | G1, lowercase g01, G001: recognise with compatibility diagnostic, preserve raw spelling/span. | 7721–7724 | Implemented; verified by legacy suite |
| Historical SR | Header 1x1 no-op; 1x1 close marker; subsequent SR closes/restarts prior; M02/M00 implicitly closes active SR. | 7730–7741 | Implemented; verified by legacy suite |
| Deprecated .AperFunction values | Drawing, CutOut, Slot, Cavity; preserve source values and diagnose compatibility usage. | 7744–7756 | Implemented; verified by legacy suite |
| Standard Gerber / RS-274-D | Missing format/units/aperture wheel cannot be guessed. Provide explicit config/API context and precise missing-context errors. External wheel file syntax was never standardised. | 7762–7795 | Implemented; verified by legacy suite |
| Aperture ID reassignment | Preserve earlier exposures; replacement affects later uses only. Revoked in 2013; compatibility warning. | 1822–1843,8234–8236 | Implemented; verified by legacy suite |
| Macro reassignment | Evaluate RHS with prior values, then replace variable; default enabled; false flag restores strict rejection. Exact string IDs must retain M06 >2^53 fix. | 2740–2770 | Implemented; verified by legacy suite |

## Invalid historical constructs: handle explicitly, never guess

- `%ICAS*%` is an **invalid pseudo-command**, not valid deprecated syntax (6735–6737). The supplied board uses it. Proposed compatibility policy: recognise exactly this known inert marker with an explicit warning; do not map arbitrary IC commands to valid transformations or ignore arbitrary unknown commands.
- FS `D` and `N2` are listed as invalid in current Gerber (6738–6744). Some historical exporters use explicit decimal coordinates/sequence metadata. Any compatibility aliases must have unambiguous documented decoding and a warning; do not silently assume leading/trailing omission for ambiguous data.
- Unknown geometry-changing commands remain fatal. Supporting known historical syntax is not a licence to discard arbitrary transforms.

## Implemented configuration/API

Root **gerber.config.json**:

- `allowMacroVariableReassignment: true` — requested flag, default allowed.
- `negativeImageBoundsMm: null` — optional explicit finite world-mm frame for converting unbounded IPNEG to SVG/DXF. If absent, give a bounds-required diagnostic; do not invent manufacturing extents or silently crop.
- `standardGerber: null` — optional external units, coordinate format and aperture definitions for headerless RS-274-D. Missing information must be diagnosed, not inferred.

Standalone parser/interpreter must not import app config or file-system APIs. Interpreter accepts typed per-call options; direct importer and real Worker both load/use the app config. Include root config in browser evidence fingerprints so changing the flag cannot leave stale evidence looking valid. Strict mode/config false must be tested separately from compatibility defaults. Config edits must document whether rebuild/restart is required.

## Geometry details that need implementation attention

1. **MI/SF versus aperture placement:** transform graphic coordinate locations but keep aperture-relative offsets/sizes unchanged. For aperture blocks, their internal geometry is an aperture definition; decide/apply the same exclusion consistently.
2. **Repeat offsets:** apply coordinate-only mapping before SR copies so I/J repeat distances do not get mirrored/scaled. Whole-image OF/IR applies after expansion.
3. **Non-uniform SF on arcs:** circular centreline becomes elliptical; region curves need bounded tessellation; circular-aperture stroke keeps a circular beam. Sampling plus clipping errors must fit the declared 0.005 mm budget, not add up beyond it.
4. **Rectangle strokes:** use a fixed-orientation Minkowski sweep; a linear move has area w*h+abs(dx)*h+abs(dy)*w. Curved sweep must also preserve fixed aperture orientation.
5. **IPNEG:** inversion over infinite plane cannot be faithfully represented as an unconstrained finite DXF/SVG. Explicit frame in config/API provides correct complement within requested bounds. Invert only root image, not aperture-local exposure groups.
6. **Moire:** each ring's clear centre is local to the primitive, so it must not erase earlier macro material; union crosshairs with rings; a final ring with no inner room becomes a disc.
7. **Rectangular holes:** centred unrotated hole in a rotated standard polygon; independently test C/R/O/P containment and transforms. Zero optional holes and zero-size legacy apertures need explicit no-artwork semantics, not degenerate successful contours.
8. **Modal state:** change interpretation state before plotting; avoid synthesising an unintended draw when processing state-only words. Preserve coordinate increments/source units independently from global image transforms.
9. **Resource bounds:** 10000 expanded exposures by default (configurable with `maxExpandedExposures`), 200000 input/output vertices, source/command limits and cancellation stay enforced; added sampled sweeps must remain bounded.

## Approved reference cases (truth authored before geometry changes)

| ID | Feature/truth |
| --- | --- |
| L001 | Reassign supplied/local variable: (2+2)*2 gives diameter8, circle at(5,4), area16pi. |
| L002 | Inch/absolute neutral G/M controls and names; circle radius2.54 at(25.4,12.7). |
| L003 | G71/G91 positions(1,2),(3,1), radius.25, total area pi/8. |
| L004 | Fixed-order coordinate transforms and IR: rectangle centre(-7,-3), size1x2; AS device-only. |
| L005 | Macro offset excluded from MI/SF: circle centre(-9,-2), radius.5. |
| L006 | Repeat step not scaled/mirrored: centres(-4,9),(1,9), diameter1. |
| L007–L010 | Rectangular holes in C/P/R/O; independent area, orientation and bounds. |
| L011 | Fixed rectangle linear sweep: area13, six-vertex hull. |
| L012 | Fixed rectangle quarter-arc sweep: area14; independent circular-sector boundary. |
| L013 | Elliptical centreline with circular beam: Simpson-checked length plus pi*r² cap area. |
| L014 | Non-uniformly transformed circular region, IR90: ellipse axes2/4, area8pi. |
| L015–L017 | Moire separate rings, final disc, rotated crosshair/ring union with 8 holes. |
| L018 | Primitive2 equals20, rotated diagonal vector, area5. |
| L019 | Primitive22 rotated lower-left rectangle, area8. |
| L020 | Header/transition/EOF SR conventions: four circles at0/3/10/15. |
| L021 | Aperture ID replacement preserves old/new circle sizes, total area5pi. |
| L022–L023 | Explicit-frame negative image and nested island: 100−4pi /100−3pi. |
| L024 | Standard Gerber uses explicit2.3 format/mm external wheel. |
| L025 | Named invalid historical aliases plus explicit decimal/sequence fields. |
| L026 | G74 zero-degree centreline with circular beam; exact zero-length behaviour needs independent review. |

The draft generator's L003 area was initially written pi/2; unrelated ezdxf summation caught it. Corrected to pi/8 **before registration/approval or production changes**. No approved fixture was changed.

## Original-renderer disagreements (quarantined; approved flats/math are authoritative)

- gerbv2.13.0 CLI ran without GUI for originals/available flat equivalents; logs and SVGs are in tests/fixtures/legacy. Successful exit alone is not proof.
- **L004–L006:** gerbv SVG visibly applies image scale/mirroring to aperture geometry as well. Primary spec expressly excludes apertures/repeat distances. Quarantine original transform images; independently derived flat equivalents must establish numerical truth.
- **L012:** rectangular-aperture arc output appears encoded as a stroked arc, potentially circular rather than fixed-rectangle sweep. Inspect and compare to independent six-vertex/arc boundary; add region-based flat equivalent.
- **L013:** non-uniform SF stroke needs independent native SVG elliptical-centreline/circular-stroke validation. gerbv's transform may scale the beam incorrectly.
- **L015–L017:** moire SVG circles use black stroke and reported viewport may omit longer crosshair extents; verify/quarantine and add explicit standard-circle/polarity/rectangle expansions. Mathematical/ezdxf facts must not be replaced to match a renderer bug.
- **L022–L023:** gerbv negative image has no explicit finite frame; it does not establish framed complement truth. Use analytical frame and flat positive equivalent.
- **L024:** original headerless input reports missing apertures/format, as expected without external wheel; flat equivalent supplies known context.
- **L025:** original rejected as unknown file type; current-spec flat equivalent plus explicit compatibility policy is needed.
- **L026:** gerbv emits a zero-radius arc path, not a normal area disc. Resolve intended zero-length sweep semantics with primary spec and flat equivalent; keep disputed until decided.

Do not claim these originals agree. viewer-review.json preserves acquisition status; final approved review.json identifies quarantines and independent flat evidence.

## Verification and checkpoints

Baseline all fourteen M08 gates passed at bd951d3; parser0.2.0, Next16.3.8, Node22.23.1, pnpm12.3.4; earlier history/tags preserved. This follow-up must add test:legacy and verify new config/parser/package/geometry/Worker paths. Necessary real in-app original-board loading is authorised; do not use LibreCAD. Preserve source fingerprints and actual pass/fail/skipped outcomes. Use separate scoped checkpoint commits, then follow-up verification and ff-only main advance; do not run normal milestone:complete again for an existing tag.

**Production changes so far:** full inventory implemented in separate parser/config/aperture/image-state checkpoints. Missing physical context, ambiguous coordinates, resource limits and unsupported wide circular caps fail explicitly.
**Checks so far:**51 dedicated legacy tests,26 SVG comparisons,104 independent DXF readbacks,250 earlier non-workflow tests and224 prior full-unit tests; production builds/types/lint and real Worker/default/strict/context browser checks. Final15-gate run pending.
**Next checkpoint:** finish current default browser/evidence checks and source validation, then all15 guarded follow-up gates and ff-only integration.

## Recovery update: independent reference checkpoint

L001–L026 are independently approved and hash-frozen; see docs/reference-fixtures/LEGACY-REVIEW.md and tests/fixtures/legacy/review.json. Original disagreements are quarantined, not rebaselined. Added flat region/circle/rectangle and sampled ellipse expansions. Read-only legacy_reference_review confirms mathematical areas/topology and resolves G74: zero-degree D01 exposes the aperture (primary page13). Parent inspected the mathematical/gerbv montage and unrelated DXF audits. `pnpm test:reference` passes. Generator refuses registered overwrites.

Historical parser 0.3.0 is implemented with typed parameters/control/end codes, warnings and modern-only option. Neutral unit/notation/selection/name/stop markers work; unimplemented image transforms/rectangular holes/SR implicit close are guarded fatal. Seventy-six parser/AST/neutral tests and isolated package install/import/types/browser bundle checks pass. Next: commit parser section after full build/type checks; implement requested config/reassignment, then approved geometry families.

Parser checkpoint verification: production `pnpm build` and `pnpm typecheck` pass; 76 focused tests plus isolated parser0.3.0 consumer pass. Existing G74 reference now carries a compatibility warning; its numerical expectations remain unchanged. Full unit rerun follows.

## Recovery update: reassignment/config section

Reference checkpoint f378a97 and typed parser checkpoint f29d1d4 are committed. Root gerber.config.json now sets allowMacroVariableReassignment=true; standalone per-call options validate flags/context and false restores rejection. RHS uses previous value; exact large variable IDs preserved. Direct importer and actual Worker share bundled config; changing file requires rebuild/restart. Valid .txt Gerber is now parsed, unrelated text still fails. Config included in source fingerprint/scoped root paths.

67 focused tests pass. Unmodified private supplied board now succeeds in CLI: 293 commands, no syntax/errors, expected compatibility warnings, 244 components/6 holes, bounds (8.8,4.7)–(312.7,170.1493), area760.6032517377542. These measured production values are diagnostics, not independent golden truth. Actual browser verification pending.

Full-unit review found disposable milestone tests rewriting expected review metadata without refreshing a duplicate reference-file hash. Test-only sandbox helper corrected; approved project fixtures unchanged. Full types/build and unit verification rerun before checkpoint. Remaining legacy geometry/state work is still pending.

Config checkpoint validation: `pnpm build`, `pnpm typecheck`, `pnpm lint` pass; 67 focused tests pass. Full unit run is still active; outcome must be recorded before final verification. Exact next action: implement approved rectangular holes/primitives/strokes, then coordinate/image semantics and legacy SR/state; preserve separate commits.

## Recovery update: aperture geometry section

Config checkpoint83f3ae4 passes all224 unit tests, production build/types/lint. Approved L007–L012/L015–L019 now pass physical area/bounds/topology: C/R/O/P rectangular holes, fixed rectangle linear/arc sweep, primitives2/22/6, intrinsic moire local union, zero omitted components/apertures. Negative dimensions/uncontained holes still fail. Strict modern-only option rejects old primitives/rectangular strokes.

Implementation uses exact convex hull for linear rectangle sweeps; curved fixed rectangles and non-circular coordinate-scaled circle beams use bounded sampled centrelines. Centreline chord budget1µm + fine beam boundary1µm + nanometre integer grid stays below5µm. Curves are explicitly approximated and bounded to998 sample segments/200000 aggregate vertices. No golden values changed. Eighty focused geometry/advanced tests pass; build/types follow before checkpoint.

A historical rectangular hole is fixed against the standard polygon rotation modifier. Modern loaded LM/LR/LS transforms apply the whole defined aperture, consistent with their later semantics. This distinction must remain documented/tested.

Next: coordinate-only MI/SF before aperture placement and SR offsets, whole-image OF/IR afterwards; IPNEG frame complement; G74 least-residual/zero sweep; legacy SR/modal/external-wheel states. Browser/follow-up gates still pending.

Aperture section final build/type checks pass. Committing separately before image/state work; approved fixture bytes unchanged.

## Recovery update: image/state implementation

Aperture checkpoint40071f9 is committed and buildable. MI/SF now map source-coordinate placement/centrelines/regions only, excluding aperture-local/block geometry and repeat distances. OF/IR apply to expanded whole image in fixed order, independent of textual order. AS stays device metadata. IPNEG resolves the positive LP sequence then subtracts it from the explicit frame, which correctly crops even restored clear areas outside the frame and avoids adding a background to the source exposure budget. Missing frame is actionable/fatal. Failed final compositing sets geometry null.

Legacy SR identity/transition/EOF closure, future-only aperture replacement, G74 best-residual/zero-degree handling, explicit external Standard Gerber context and obsolete attribute warnings are implemented. D01 modality ends on every other D code. Two old **draft** syntax inputs incorrectly relied on modal D03; independently corrected from primary Ucamco p206 and checksum updated, retaining numerical expectations. No approved truth changed.

`pnpm test:legacy` passes49 tests,26 unrelated SVG XML/raster comparisons and104 ezdxf outline/HATCH/mm/in audit/area/topology readbacks. Nested moire HATCH uses Outermost flag only at depth1; deeper holes verified by signed winding, rather than treating every hole as Outermost. All250 non-workflow unit tests pass. The fifteen-gate M08 follow-up adds test:legacy.

Remaining limitation: native circular sweeps with radius wider than the centreline or overlapping caps remain explicit failures, as before; this is future geometry work, not falsely claimed legacy syntax support. Nonuniform SF/rectangle arcs use bounded approximation. Resource limits remain explicit. Next: production types/build, separate state checkpoint, real in-app Worker/original-file/controls/export checks and all15 guarded follow-up gates; ff-only main after verified commits without moving tags.

State section final `pnpm build`, `pnpm typecheck`, `pnpm lint` pass;250 non-workflow tests and full dedicated exports pass. Next exact action: commit current image/state/export-gate section, start owned production server3108 (do not stop user dev server), perform actual in-app delta checks, refresh evidence source fingerprints, run guarded15 gates, then ff-only main.

Browser recovery update: production3108 loaded unmodified private board (51.30ms,244components/6holes), rendered expected annular/pad layout and downloaded SVG; private screenshot stays ignored. Default Worker loaded23 legacy references and clearly rejected3 requiring configured negativeframe/externalwheel. Header-order review removed premature G90/G91 error before FS (later FS wins), with regression. Next: temporary config false+frame+wheel browser checks, restore exact shipped defaults, rebuild/reload, current screenshot/control checks and15-gate follow-up. Owned server session54612; user dev process untouched.

Temporary browser-config experiment active: shipped root bytes backed up at ignored artifacts/gerber-default-config.json. Root currently false reassignment plus approved L022frame/L024externalwheel; restore backup before any checkpoint/final gate. JSON-context review found TypeScript literal inference required runtime unknown-input validation, now fixed with malformed/unknown-option regressions.51 legacy tests plus104 DXF/26 SVG reads pass. Next: build/start3108/verify25ready+L001failure, enabletrue in samecontext/verifyall26ready, then restore defaults exactly/rebuild/reload. Do not commit temporary config.

Temporary config experiment completed: strict false+explicit contexts25loaded/1reassignedmacro rejected; allowed true+samecontexts26loaded/0rejected. Actual negativeisland L02390.575222mm²/2components/1hole and externalwheel L024pi/1component verified in inspector. Moire L017eight holes/16.478101mm² within approved0.06 tolerance, actualCanvas reviewed. Root default bytes restored exactly from backup. Next: rebuild/restart final default3108, complete controls/exports/delta evidence, all15gates. No temporaryconfig is staged.

## Future work and explicit unclaimed scope

- Independently compare the official package's numerical geometry/topology with its eight reference PNGs. The recorded eleven-file acceptance audit is not a full official correctness pass; keep licence-restricted inputs/images ignored until redistribution is resolved.
- Implement and independently reference native wide/overlapping-cap circular sweeps; current resolver fails explicitly. Do not replace analytical expectations to make those pass.
- Validate filled HATCH in another native CAD GUI if required; ezdxf audit/read-back passes, OpenSCAD outlines work but HATCH is unsupported there. Never launch LibreCAD.
- Keep already approximated aperture-block enlargement fatal until a scaling-aware reference/tolerance design exists.
- No universal external-aperture-wheel file syntax exists; the implemented explicit config/API context is supported. Vendor-specific wheel readers would be separately scoped future adapters.

Final browser recovery update: shipped-default build rerun confirms privateoriginal244components/6holes with noerrors; screenshot remains ignored. Fresh baseline picker/alignment/duplicate-error/removal/rename/reorder/visibility/opacity50%, keyboardfocus/pan/zoom/fit and(-3,-4)→(0,0)5mmmeasure checks pass; groupedinchSVGindependentXMLpasses. Actualcancelretainedoldlayer; subsequent1000componentF042Worker98.40ms. Nativecolour DOMfill didn't alter nativewell; retain earlier unchanged nativepicker evidence, do not claim a new colour-change check. IndependentCanvasnegativepixel samples pass; context/moire/ellipse/alignedscreenshots saved. Ownedserver34268/tab9 closed, viewportreset; userdevserveruntouched. Exact next action: record current fingerprints/evidence, scoped safety/evidence commit, freeze source and run all15follow-up gates; after pass update reports, commit and ff-only main without moving tags.

Final safety/evidence checkpoint validation: production default build, strict types and51dedicatedlegacy tests/104DXF/26SVG reads pass. `pnpm test:e2e` passes12DOM/viewer tests plus recorded source/image/physicalpixel checks including new configurednegativeplane. Temporarycontexts are documented evidence only; root gerber.config.json has no diff from shippedtrue/null/null. Next exact action: commit this buildable source/config/browser-evidence section, freeze source and run scripts/verify-milestone-follow-up.ts M08. Do not edit during guarded run.

## Recovery update: final comment-alias ambiguity

ad3c7ee preserves the buildable safety/config/browser-evidence checkpoint. The first guarded run passed lint/types/fullunit/build/reference/parserpackage and reachedlayers, but was deliberately interrupted; do not claim15gates complete. A read-only final probe confirmed `G40*` was classified as G4comment text0 and accepted with geometry/noerrors. This is unsafe ambiguity inherited from the comment-prefix regex and broadened historical spelling; unknown controls must not silently succeed.

Immediate next action: narrow legacyG4/G004 comment aliases to an unambiguous code boundary while preserving canonicalG04's legal comment text. Add G40/G41/G42 rejection and validG4/G004/canonicalnumericcomment regressions, build/pack/test, actualWorker bad-control/valid-file check, update fingerprints and restart all15gates with frozen source. Do not change approved geometry truth. Ownedguard48576 stopped; allownedbrowsers/appservers already closed; shipped rootdefault restored.

Comment-alias safety correction is implemented: G40/G41/G42/G0040 rejected, unambiguous G4/G004 and canonicalnumericG04comments preserved.52legacytests, all26SVG/104DXFreads, packedparser0.3.0 and productionbuild pass. ActualfinalWorker loads2validsamples/rejectsG40 with disabledper-layerexports; unmodifiedprivatefile still244components/6holes/760.603252mm² (46.00ms). Source/imagefingerprints refreshed with separate rejection screenshot. Owned57032/tab10 closed and viewportreset. Firstguard had261fullunitpasses but was interruptedbefore15complete; restartall15now after scoped safetycommit.

All15guardedgates passed at a8f7e53 with262unit tests and unchangedsource/main. Beforefinalhandover, primarygrammar8.1.7/8.1.8/8.1.9 explicitly makes bothA/Bparts optional for MI/OF/SF. Parser had unnecessarily requiredatleastoneaxis. Next: allow those neutralomitted-axisforms, verifyidentityagainstapprovedF001/unrelatedgerbv, addregressions/browserdelta, then rerun15gates on a separatecheckpoint. Noapprovedtruthchanges.

Omitted-axis MI/SF/OF forms nowacceptedwiththeiridentitydefaults, notunknowncommands.53dedicatedtests/26SVG/104DXFreads andproductionbuildpass. Independentgerbvvariant/flatSVGbyteidenticalSHA256d85edb2477db71cc19f76d2095e9b902bf25d239a10fc612ceffb9acbd72cd15; actualfinalWorkerretainsF001pi/onecomponent/zero holes/exactbounds. EarlierrelativeCLIacquisitiondidnotproduceoutputs; rerunwithabsolutepathssucceeded. Newhashedscreenshot/fingerprintrecorded. Owned68438/tab11closed, viewportreset. Next: scopedneutralgrammarcheckpoint andfinal15gaterun; nofurtherfeatureexpansionduringverification.

## Final completion and recovery receipt

All15guarded gates pass at3a02bb7, with263unit tests,53legacy tests,26SVG comparisons and104DXF readbacks. Reference approvals, every verification-log SHA256 and unchanged-source/main guard were checked. Receipt saved at tests/compatibility/m08-legacy-verification.json. Final manufacturing/browser source fingerprint:e829de84c39b12a340f0af307001c9c88f852ba48bb68f51d0ab5c183f6af6df. No production source changes after verification; completion commit is reports/receipt only.

Checkpoints retained: fc86e5d recovery inventory; f378a97 independent truth; f29d1d4 historical parser;83f3ae4 configuration/reassignment;40071f9 aperture geometry;4efd27d image/state;ad3c7ee Worker/config evidence;a8f7e53 unknown-control safety;3a02bb7 omitted-axis forms. Main advances by fast-forward. Annotated milestone/M08 still points to bd951d3; prior tags/commits are unchanged. No LibreCAD, worktrees, remote shell or push. All owned test processes/tabs closed; shippedtrue/null/null config restored.

Future items remain explicitly separate above. In particular, this is not a numerical pass against every official-package PNG, nor a claim of native CAD GUI HATCH verification. Known unsupported wide circular caps and approximated-block enlargement remain fatal. Recovery ledger was updated and committed throughout this work.


## paste-sample.gbr correction (2026-10-11)

User clarified that missing comment terminators were a sample mistake and explicitly requires comments missing `*` to remain invalid. On rereading the private file, both G04 lines already had their corrected `*`. Removed only the remaining empty leading `*` line, preserving every following byte and CRLF. Pre-edit bytes backed up only under ignored artifacts/paste-sample-before-correction.gbr. No customer artwork is committed.

Discarded the uncommitted compatibility experiment and its tests; parser syntax rules remain unchanged. Incomplete comments must not be accepted. Verification is complete below. No geometry implementation or golden changes are needed.


Verified final correction: production build PASS; unchanged parser's six historical syntax tests PASS; direct shared import PASS; actual production in-app picker/Worker PASS (1 imported/0 rejected,43.10 ms,no console warnings/errors). Bounds (8.8,4.7)-(312.7,170.1493) mm,area760.6032517377542 mm²,244components/6holes. Removing the two comment terminators in a diagnostic copy still produces fatal errors and null geometry. Corrected file SHA256:3a2ef11fa3de8fd57c2584d628e65b93333a4d9b1ba38971a5b8ea5cd8ae5e44. Private receipt/screenshot/backup remain ignored under artifacts; no proprietary source in Git. Owned production server and tab closed; user servers untouched. COMPLETE; no implementation remains.


## Diagnostic React key collision — 2026-10-11

Repeated macro instantiations legitimately emit identical warning code/span/message triples. The layer JSX used that triple as its React key and collided. Each warning now includes its occurrence index within the immutable per-import diagnostic list; diagnostics are retained and the key stays stable through rename/visibility/reorder changes. A scoped lint explanation records why an index is appropriate here. No parser or geometry change.

Verification: six DOM import/control tests (including a new four-warning console-error regression) PASS; strict typecheck and production build PASS;13 DOM/viewer tests plus recorded fingerprint/image/physical-pixel checks PASS. Actual in-app production Worker retains both warnings from the private sample after rename/visibility updates, with244components/6holes and no console warnings/errors. Only the diagnostic-key delta was reviewed; earlier unchanged geometry/config/control evidence remains historical, explicitly recorded rather than rerun. Owned server/tab closed. An initial server start raced the unfinished build and lacked prerender-manifest.json; starting after build completion passed.

Completed: lint PASS; scoped buildable checkpoint and fast-forward main preserve all earlier commits and tags. No further action required. Full fifteen-gate milestone verification was not rerun for this local presentation fix.


## Standalone leading asterisk compatibility — 2026-10-11

COMPLETED. Bottom paste file failed solely on its leading empty `*` command. Removing it proved the remaining macro geometry already loads (374 components/0holes,459.6003654913432 mm²). Andy explicitly requests accepting that prefix in the app, while retaining required comment terminators. Restored only our earlier prefix removal after confirming all remaining bytes still match the ignored original backup.

Ucamco2026.05 §3.3 requires non-empty words before `*`; the prefix is a non-standard compatibility exception. Accept only before the first command, emit LEGACY_SYNTAX warning, retain raw/span as an empty comment AST node. Modern-only `allowLegacySyntax:false` rejects it. Empty commands later, missing G04 terminators, unknown geometry and resource truncation remain fatal. No geometry/golden change. Approved F001 independently establishes unchanged bounds/area/topology; string/byte/spans/direct-import/strict/negative regressions pass. Next: full unit/package/types/build and actual original-file Worker check, refresh scoped evidence, format both workspaces/Python before checkpoint.


Scope update: Andy requires all subsequent data-file access to remain within the project directory. Use ignored artifacts/paste-bottom-sample-original.gbr, not the customer-folder path. Interrupted verification chain stopped; rerun checks with TEMP/TMP redirected to artifacts/verification-temp so isolated test repositories/packed consumers remain within the project. No further outside-project data access.


Completion: all266 unit tests,55 focused legacy tests,13 DOM/viewer tests, packed offline Node/declarations/isolated-browser parser consumer, strict types, production build, lint, approved reference hashes/analytical checks,26 independent SVG comparisons and104 DXF readbacks PASS. Final in-app production Worker: project-local original bottom paste with leading `*` loads374components/0holes/459.600365mm² in54.00ms; approved F001 prefix loads exact bounds/pi/1component/0holes in6.70ms; missing comment terminator remains rejected, per-layer exports disabled. No console warnings/errors. Private screenshot/backup remain ignored. No customer-folder access after Andy's project-only instruction; test temporary repositories/consumers stayed under artifacts/verification-temp. Owned server/tab closed.

Final source fingerprint:941572b746e7fcb4294f595543dad6e8594099ef688218d4d512ac6a2f86a70d. First lint attempt found import ordering only; corrected and rerun PASS. Interrupted verification is not claimed as a pass; the complete project-local rerun passed. Only leading-star parser delta is newly browser-reviewed; earlier unaffected reference/config/control screenshots are retained as explicitly historical evidence. Existing fifteen-gate completion receipt/tags remain unchanged. Implementation COMPLETE. Save the separate buildable checkpoint on milestone/M08; defer main advancement while the unrelated concurrent AGENTS.md testing-policy edit remains uncommitted. Preserve that user edit and all previous commits/tags. No further implementation or testing remains.
