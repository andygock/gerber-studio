# Legacy Gerber implementation and recovery ledger

**Last updated:** 2026-10-11 (Australia/Sydney)
**State:** LEGACY_IMPLEMENTED; export/browser/final follow-up verification in progress
**Checkout:** S:/www.temp/gerber-studio — one checkout, one writing agent, no worktrees
**Branch:** milestone/M08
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
4. Inspect scripts/reference/legacy-fixtures.py and tests/fixtures/legacy. They contain 26 **draft**, independent references. Do not treat their generated values as production output or automatically approve them.
5. Review external-renderer discrepancies below; add independent flat-equivalent sources where needed, then record approvals/date/hashes in the fixture manifest **before production geometry changes**.
6. Implement config/reassignment and typed legacy parsing with safe neutral handlers, then geometry semantics and remaining state conventions. Commit only buildable sections; unimplemented geometry-changing parameters must remain explicit failures during intermediate checkpoints.
7. Refresh source-fingerprinted browser/tool evidence and run all existing M08 follow-up gates plus a new dedicated legacy suite. Use scripts/verify-milestone-follow-up.ts so completed tags stay unchanged; fast-forward main only after successful verification.

**Immediate next action:** Finish independent fixture review/approval (especially transform, negative-plane, moire, elliptical/rectangular arc cases), then implement the config/parser section. No production source has been changed yet.

## Files already created/changed

| File | Purpose/status |
| --- | --- |
| docs/milestones/M08-LEGACY.md | Living follow-up ExecPlan; implementation pending. |
| docs/PROGRESS.md | Marks active legacy follow-up and ordinary milestone branch. |
| scripts/reference/legacy-fixtures.py | Independent authoring/calculation/ezdxf/gerbv generator, no production imports; refuses overwriting registered references. |
| tests/fixtures/legacy/l001–l026.* | Draft sources, analytical facts/SVG, unrelated DXF where exact contours are available, gerbv originals/flat variants and logs. |
| tests/fixtures/legacy/viewer-review.json | External run results, currently REVIEW_PENDING; exit code zero is not numerical approval. |
| artifacts/spec.txt | Ignored local extracted primary Ucamco specification, revision 2026.05. |
| artifacts/inspect-pasted-gerber.ts | Ignored diagnostic script for the user's private supplied board. |
| artifacts/pasted-paste-compatible.gbr | Ignored diagnostic normalisation copy; original private attachment untouched. |

Keep the private supplied board outside Git. It is a local end-to-end example, not an automatically approved release golden.

## Primary sources and inventory

Primary specification: Ucamco Gerber Layer Format 2026.05, local verified PDF/extracted text. Public source: https://www.ucamco.com/files/downloads/file_en/554/gerber-layer-format-specification-revision-2026-05_en.pdf . The read-only independent audit was performed by legacy_spec_inventory; it changed no files. Lines below refer to artifacts/spec.txt.

| Feature to implement/check | Required semantics | Primary lines | Status |
| --- | --- | --- | --- |
| G54 | Optional aperture-selection prefix; no geometry effect. | 6868–6870 | Pending |
| G55 | Optional flash prefix; no geometry effect. | 6872–6874 | Pending |
| G70 / G71 | Inch / mm unit state; dimensions/coordinates must retain physical meaning. | 6876–6879 | Pending |
| G90 / G91 | Absolute / incremental coordinate state. | 6881–6885 | Pending |
| G74 | Existing partial support; quarter-arcs, least-residual centre choice, coincident endpoints mean 0 degrees rather than 360. | 7266–7440 | Audit/improve |
| M00 / M01 | M00 ends like M02; M01 is optional stop with no image effect. | 6892–6899 | Pending |
| ASAXBY / ASAYBX | Output-device axis mapping only; **no change to computer-to-computer data-axis artwork**. Preserve metadata/warning. | 6944–6976 | Pending |
| IN / LN | Image/section names; metadata only, no geometry effect. IN once initially; LN may recur. | 6985–7013,7096–7125 | Pending |
| IPPOS / IPNEG | Whole-image positive/complement polarity. NEG initially dark infinite background, dark/clear effects toggle; first graphical object must be dark. | 7016–7051 | Pending; explicit finite export frame needed |
| IR0/90/180/270 | Rotate **all** image objects counterclockwise around origin, including apertures. | 7058–7088 | Pending |
| MI A/B | Mirror coordinate data only, not aperture dimensions/local geometry or SR distances. | 7127–7169 | Pending |
| SF A/B | Independently scale coordinate data only; apertures/SR distances unchanged. Factors 0.0001–999.99999. | 7219–7258 | Pending |
| OF A/B | Whole-image translation in source units; omitted axes zero; offsets at most ±99999.99999. | 7177–7210 | Pending |
| Transform ordering | MI → SF → OF → IR → AS, independent of textual order. AS remains device metadata for exchanged image geometry. | 6944–6951 and repeated command sections | Pending |
| Trailing zeros / incremental FS / older precision | Already partly supported; independently verify physical coordinates and changing modal state. | 7448–7506 | Verify/extend |
| Rectangular standard-aperture holes | Extra width/height modifiers for C/R/O/P; positive contained hole, not rotated by polygon's primitive rotation modifier. Confirm loaded-transform interactions independently. | 7508–7548 | Pending |
| Solid rectangular-aperture D01 | Fixed aperture orientation, not aligned to stroke direction. Support linear and arc sweeps. | 7550–7576 | Pending |
| Macro primitive 2 | Identical to vector line code 20. | 7578–7581 | Pending |
| Macro primitive 22 | Lower-left rectangle, then rotation about macro origin. | 7582–7614 | Pending |
| Macro primitive 6 | Exposed moire: concentric rings, possible final disc, crosshairs, rotation about macro origin; zero suppresses components. | 7618–7672 | Pending |
| Combined G01/G02/G03 and D01 | Change state before same-word coordinates; already partly supported. | 7680–7694 | Verify |
| Modal D01 | Only D01 persists; after D02/D03/aperture selection bare coordinate operation is undefined. Current interpreter appears too permissive here; review before changing tests. | 7696–7719 | Pending audit |
| Historical G spelling | G1, lowercase g01, G001: recognise with compatibility diagnostic, preserve raw spelling/span. | 7721–7724 | Pending |
| Historical SR | Header 1x1 no-op; 1x1 close marker; subsequent SR closes/restarts prior; M02/M00 implicitly closes active SR. | 7730–7741 | Pending |
| Deprecated .AperFunction values | Drawing, CutOut, Slot, Cavity; preserve source values and diagnose compatibility usage. | 7744–7756 | Pending |
| Standard Gerber / RS-274-D | Missing format/units/aperture wheel cannot be guessed. Provide explicit config/API context and precise missing-context errors. External wheel file syntax was never standardised. | 7762–7795 | Pending |
| Aperture ID reassignment | Preserve earlier exposures; replacement affects later uses only. Revoked in 2013; compatibility warning. | 1822–1843,8234–8236 | Pending |
| Macro reassignment | Evaluate RHS with prior values, then replace variable; default enabled; false flag restores strict rejection. Exact string IDs must retain M06 >2^53 fix. | 2740–2770 | Pending |

## Invalid historical constructs: handle explicitly, never guess

- `%ICAS*%` is an **invalid pseudo-command**, not valid deprecated syntax (6735–6737). The supplied board uses it. Proposed compatibility policy: recognise exactly this known inert marker with an explicit warning; do not map arbitrary IC commands to valid transformations or ignore arbitrary unknown commands.
- FS `D` and `N2` are listed as invalid in current Gerber (6738–6744). Some historical exporters use explicit decimal coordinates/sequence metadata. Any compatibility aliases must have unambiguous documented decoding and a warning; do not silently assume leading/trailing omission for ambiguous data.
- Unknown geometry-changing commands remain fatal. Supporting known historical syntax is not a licence to discard arbitrary transforms.

## Configuration/API design decisions pending implementation

Proposed root **gerber.config.json**:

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
9. **Resource bounds:** 1000 exposures, 200000 input/output vertices, source/command limits and cancellation stay enforced; added sampled sweeps must remain bounded.

## Draft reference cases (production untouched)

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

## External-renderer review findings (not yet approved)

- gerbv2.13.0 CLI ran without GUI for originals/available flat equivalents; logs and SVGs are in tests/fixtures/legacy. Successful exit alone is not proof.
- **L004–L006:** gerbv SVG visibly applies image scale/mirroring to aperture geometry as well. Primary spec expressly excludes apertures/repeat distances. Quarantine original transform images; independently derived flat equivalents must establish numerical truth.
- **L012:** rectangular-aperture arc output appears encoded as a stroked arc, potentially circular rather than fixed-rectangle sweep. Inspect and compare to independent six-vertex/arc boundary; add region-based flat equivalent.
- **L013:** non-uniform SF stroke needs independent native SVG elliptical-centreline/circular-stroke validation. gerbv's transform may scale the beam incorrectly.
- **L015–L017:** moire SVG circles use black stroke and reported viewport may omit longer crosshair extents; verify/quarantine and add explicit standard-circle/polarity/rectangle expansions. Mathematical/ezdxf facts must not be replaced to match a renderer bug.
- **L022–L023:** gerbv negative image has no explicit finite frame; it does not establish framed complement truth. Use analytical frame and flat positive equivalent.
- **L024:** original headerless input reports missing apertures/format, as expected without external wheel; flat equivalent supplies known context.
- **L025:** original rejected as unknown file type; current-spec flat equivalent plus explicit compatibility policy is needed.
- **L026:** gerbv emits a zero-radius arc path, not a normal area disc. Resolve intended zero-length sweep semantics with primary spec and flat equivalent; keep disputed until decided.

Do not claim any of these originals independently agree yet. Generated viewer-review.json still says REVIEW_PENDING.

## Verification and checkpoints

Baseline all fourteen M08 gates passed at bd951d3; parser0.2.0, Next16.3.8, Node22.23.1, pnpm12.3.4; earlier history/tags preserved. This follow-up must add test:legacy and verify new config/parser/package/geometry/Worker paths. Necessary real in-app original-board loading is authorised; do not use LibreCAD. Preserve source fingerprints and actual pass/fail/skipped outcomes. Use separate scoped checkpoint commits, then follow-up verification and ff-only main advance; do not run normal milestone:complete again for an existing tag.

**Production changes so far:** typed historical parser and neutral G/M/name controls implemented in working tree; geometry-changing legacy parameters remain explicit failures until the next section.
**Checks so far:** independent generator/ezdxf mathematical read-backs and gerbv original/flat acquisition; no new production tests yet.
**Next checkpoint:** review/approve/hash independent references, then config/parser section.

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
