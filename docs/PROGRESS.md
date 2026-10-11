# Project progress

## Layer diagnostic severity filters — 2026-10-12

Added a compact All / Errors / Warnings selector with counts to Layer diagnostics. All is the initial view; counts and filtering respect the existing deprecation-warning visibility setting. Copy to clipboard and its manual fallback use the filtered list and record the selected filter. Changing filters clears stale copy feedback/fallback; an empty severity result is distinguished from a layer without diagnostics. Existing comments preserved.

PASS: pnpm exec vitest run tests/unit/browser-flows.test.ts (12 tests), root/web TypeScript, pnpm build, scoped Biome check, pnpm check:styles, whole-project pnpm format/format:check, Python ruff format/check and git diff HEAD --check. Initial lint warning from a new test non-null assertion was corrected. Full pnpm lint remains blocked by the pre-existing apps/web/app/icon.svg missing SVG title error; five existing informational suggestions remain. Browser review and full milestone gates skipped for this small presentation-only follow-up; completed receipts/tags remain historical. Next: review/save these scoped filters on master; resolve the existing favicon lint error separately.

## SVG favicon — 2026-10-12

Added `apps/web/app/icon.svg`: a compact circuit-trace G with copper-coloured pads on a dark background, discovered through the existing Next.js app icon convention. No SEO changes. Checks, tests and browser review skipped at Andy's explicit request. Next: save the scoped favicon change on master.

## Master-only milestone helpers and branch cleanup — 2026-10-12

Updated scripts/milestone.ts and scripts/verify-milestone-follow-up.ts: start/checkpoint/verify/complete and completed-tag follow-ups require master, refuse detached HEAD/other branches and never create/switch branches or perform integration merges. Starting-commit ancestry and prerequisite tags remain guarded; historical integrationBranch settings are ignored. Verification rejects source or HEAD changes during checks; checkpoint commits detect hook changes to the staged tree. Existing approvals, scoped staging, logs and completion failure reports remain enforced. Updated the hook-failure comment to refer to tagging and removed the obsolete integration-branch fallback comment with that deleted method.

Deleted all 11 non-master local branches at Andy's request. Only refs/heads/master and refs/remotes/origin/master remain; milestone tags are unchanged and no remote action occurred. Early pre-fast-forward checkpoints were not ancestors of master, so recovery copies of all deleted tips and their histories are retained in the independently verified artifacts/branch-archive/milestone-checkpoints-d717cc595b05b3a9a4bd4af8140642116a28868c.pack/.idx plus milestone-checkpoints.txt. The initial branch ancestry check stopped safely; the initial bundle contained master only, and a raw-SHA bundle attempt failed, so the verified pack is the checkpoint recovery archive.

PASS: pnpm format/format:check, .venv/Scripts/ruff.exe format . / format --check ., root TypeScript and pnpm lint (five existing informational suggestions). Initial workflow runs found two synthetic setup commits had no changes after removing branch switching; corrected with explicit empty setup commits. Final PASS: pnpm exec vitest run tests/unit/milestone.test.ts (14 tests, 180.59 s), pnpm exec tsc -p tsconfig.json --noEmit, pnpm lint, both whole-project format checks and git diff HEAD --check. Application/build/browser/full milestone checks skipped for Git-tooling-only changes. No unresolved check failures. Next: save the scoped helper migration on master; continue requested work on master.

## Branch policy correction — 2026-10-12

Andy requires all edits and checkpoint commits directly on `master`, with no branch creation/switching. Updated AGENTS.md, IMPLEMENTATION_PLAN.md, PLANS.md and M09/M11 branch guidance. This supersedes historical milestone branch/integration instructions below; completed receipts/tags remain unchanged. Existing milestone helpers still enforce the old workflow and must be migrated before use; run underlying verification commands directly as needed. Git status confirmed `master`; documentation/diff review performed. Application tests skipped for documentation-only changes. No branch was created or switched. Next: continue requested work on `master`; migrate the helpers before invoking them.

## Menu stacking correction - 2026-10-12

The top menu header now establishes a positioned stacking context at z-index 7, above the layers/preview content and existing z-index 6 context menus. The previous nav z-index alone did not protect its positioned descendants against later workspace content. Scoped in-app localhost screenshot confirms File > Open displays above the layers panel: artifacts/ui/menu-stacking.png. PASS: whole-project pnpm format/format:check, Python ruff format/check and git diff --check. No unit/build rerun for this two-line CSS correction; no existing comments removed. Next: save the scoped stacking fix on milestone/M11.

## Desktop menu follow-up - 2026-10-12

Replaced the header controls and separate viewer menu row with one 28px application menu at the top: File, Export, View, Inspect and Measure. File > Open uses the existing multiple-file picker. Export contains visible SVG/DXF, ZIP and Export settings. A dedicated native ExportSettingsDialog retains SVG/DXF mode/units, ZIP presets/format/arrangement in the existing controlled state, including per-layer export settings. Escape/Close restore focus to the Export trigger. The reusable MenuBar portals into the header while viewer actions retain their existing state; standalone Viewer keeps its own menu. Progress and Cancel import/export are shown in the status bar only while work is active. The preview gains the removed 26px menu row plus 8px header reduction; desktop minimum and camera behaviour remain intact. Existing comments are preserved.

PASS: `pnpm exec vitest run tests/unit/browser-flows.test.ts tests/unit/menu-bar.test.ts tests/unit/viewer.test.ts tests/unit/selection-flows.test.ts` (36 tests), root/web TypeScript, `pnpm lint` (five existing informational suggestions), `pnpm build`, whole-project `pnpm format`/`pnpm format:check`, `.venv/Scripts/ruff.exe format .`/`--check` and diff review. DOM coverage checks File picker invocation, shared top menus, disabled exports, modal state persistence/focus and active import cancellation retaining layers. Scoped current localhost in-app review confirms the top menu, disabled empty-board exports, compact settings modal and native Escape/focus restoration. Screenshots: artifacts/ui/desktop-menu.png and export-settings.png. Native file picking and active cancellation were not repeated; those paths have DOM regression coverage. Initial Windows text writes produced invalid UTF-8/extra blank lines; corrected explicitly and reviewed the final diff. Initial optional portal-host type and import-order check failures were fixed. No unresolved failures, geometry/fixture/coverage changes or fresh full milestone-gate claim. Completed M11 receipts/tags remain historical. Next: review/save the scoped UI follow-up on milestone/M11; no later milestone work.

## Coordinate-word compatibility and final verification — 2026-10-12

Accepted unambiguous unique X/Y/I/J permutations between leading G controls and final D operations in default legacy mode, with visible FIELD_ORDER warnings. Raw numeric lexemes/spans are preserved; modern-only mode and duplicate/misplaced-control/invalid-offset/unknown-command cases remain strict. Before implementation, independent syntax tables and unrelated gerbv canonical/permuted F001/F008 programmes established exact renderer-output equality; sources/table/outputs/review hashes are registered. Approved original fixtures remain unchanged. Packed consumer now explicitly checks the new policy.

Final PASS: `pnpm exec vitest run` — 33 files/374 tests, including workflow/property/import/Worker/geometry regressions (171.83 s); 96 focused parser/legacy/hardening tests; root/web TypeScript; `pnpm test:parser-package` packed offline Node ESM/strict declarations/isolated browser bundle; `pnpm lint` (five existing informational suggestions); `pnpm build`; `pnpm test:reference`; independent six-fixture mm/in SVG dimensions and 24 DXF outline-area/HATCH/AUDIT readbacks; committed arc-reference Git bytes versus manifest hashes; whole-project `pnpm format`, `pnpm format:check`, `.venv/Scripts/ruff.exe format .` and `--check`; diff review. Earlier radius checkpoint also passed full `pnpm test:geometry`, including old M03 independent SVG raster/13 DXF comparisons. Initial broad stale exposure assertion was fixed in its own commit; no remaining failed checks. Existing comments preserved. No private input or browser session was used; original-file success and full milestone/browser gate refresh are not claimed.

Changes are separate local buildable checkpoints on milestone/M11: explicit resource-test budget, source-radius reconstruction, independently reviewed DXF LF hash correction, bounded legacy G74 recovery, and coordinate-word compatibility. No remote push, main/master advancement, worktrees or historical tag/receipt changes. Next: restart the running app server and reload to use the new bundled config/engine, then retry the private file locally. If still rejected, the measured radius/sweep diagnostics can identify the remaining limit without sharing source geometry. This authorised compatibility follow-up is complete; no later milestone work is scheduled.

## Bounded legacy quarter-arc recovery — 2026-10-12

Independently prepared/reviewed F051/F052 before production changes: CW/CCW 10 nm tangential perturbations beyond 90°, explicit trigonometric expectations, gerbv original/G75-control agreement with exit 0/empty logs and reviewed physical-frame image. Recovery is deliberately a warned non-standard G74 compatibility exception. Eligible ≤90° candidates always win; only otherwise can legacy mode accept atan(maxArcDeviationMm/radius) excess, capped at 1°, preserving actual endpoints/direction. ARC_QUADRANT_ROUNDING remains visible; modern-only/zero-budget/large violations fail.

PASS: package builds, 74 focused arc/geometry/legacy/config tests, root types, lint, reference hashes, six independent SVG mm/in dimension comparisons and 24 unrelated DXF outline/HATCH reads/AUDITs. Source/expected/older references unchanged; separate new approval/hashes recorded. Initial broad run completed with only the obsolete exposure assertion (already fixed separately); final broad rerun awaits the field-order change. Browser/full milestone gates not rerun. Next: save this separate G74 checkpoint, then independently validate legacy field ordering and final integrated checks.

## Arc reference byte normalisation — 2026-10-12

Initial arc commit revealed ezdxf's new reference DXFs used CRLF despite Git's LF rule. Independently reviewed conversion preserves exact ARC centres/radii/angles/counts and clean ezdxf audits for F047–F050; recorded old/new hashes and approval in line-ending-review.json, updated manifest and generator. PASS: independent re-read/audit, manifest and both formatters. No source/expected/geometry change. Next: bounded G74 compatibility and safe legacy field ordering, then final integrated verification. Initial broad unit failure remains the separately fixed stale exposure assertion, not a new engine failure.

## Rounded arc reconstruction — 2026-10-12

Replaced the FS-dependent two-increment/5 nm admission ceiling with validated `maxArcDeviationMm` (default 0.005 mm; configurable 0–1 mm). Ucamco 2026.05 §4.7.2.2 permits source arc fuzziness; the configurable ceiling is a project budget, not a specification validity rule. Endpoint-equidistant circular pieces stay within the source radial band, preserve exact endpoints and direction, and share geometry between strokes/regions/preview/export. Major rounded arcs split into bounded pieces; collinear unequal endpoints cannot silently become a full circle. Error reports include deviation, limit and sweep. Existing comments and approved fixture bytes are preserved.

F047–F050 were independently authored, mathematically checked, ezdxf three-point reconstructed/read/audited, gerbv-rendered and reviewed before production edits; approval/hash/provenance is in docs/reference-fixtures/ARC-COMPATIBILITY.md and the manifest. PASS: package builds, 136 focused geometry/legacy/config/provenance/parser tests, root/web types, lint (five existing informational suggestions), production build, independent mm/in SVG dimensions and 16 DXF outline/HATCH audits/readbacks, reference hashes, both formatters. Initial focused failures were a test missing its region initial move and the unsafe full-circle promotion, both fixed. Broad unit run initially failed the separately committed stale exposure assertion; that run is still pending, not claimed green. No private file, browser interaction or full milestone gates were run. Existing completed receipts/tags remain historical. Next: commit this scoped radius compatibility change, then independently fixture/check bounded G74 quarter-arc recovery and unambiguous legacy field ordering.

## Compatibility work — resource regression checkpoint, 2026-10-12

Andy authorised rounded-arc/established-reader compatibility fixes with separate commits. Full-unit verification exposed a pre-existing parser-contract regression that still expected 1001 exposures to fail after HEAD raised the default to 10000. The test now supplies its intended 1000 limit explicitly; production defaults are unchanged. PASS: 61 parser-contract tests, both whole-project formatters and format checks. Initial broad run's obsolete assertion failed; that run is still pending, not claimed green. Arc compatibility code and independently approved F047–F050 are in progress and excluded from this checkpoint. Next: finish arc/export checks and commit the radius reconstruction separately; then address bounded G74 recovery and unambiguous legacy field ordering.

## Configurable expanded exposure budget — 2026-10-12

Andy requested a 10,000 default and file-based adjustment. Root `gerber.config.json` now sets `maxExpandedExposures: 10000`; omitted interpreter/geometry limits also default to 10,000. Positive-safe-integer validation rejects invalid settings. Interpreter layer/frame totals, aperture-block expansion, repeat copy/operand expansion and final geometry resolution use the configured limit. The redundant private interaction-group exposure cap was removed after enforcing the limit at the public resolver boundary. Other macro, source/command, coordinate and input/output vertex budgets remain unchanged. Existing comments and approved fixture bytes are preserved; analytical disjoint-square grid regressions establish count, area, bounds and topology independently without claiming new fixture approval.

PASS: `pnpm build:packages`; focused Vitest exposure/advanced/hardening/configuration/provenance/geometry/layer/archive suites (120 tests); root and web TypeScript; `pnpm lint` (five existing informational suggestions); `pnpm build`; `pnpm format`; `.venv/Scripts/ruff.exe format .`; diff review. The exact 10,000 flash/repeat boundaries succeed, 10,001 fails at default, a 10,001 override survives final resolution, and reduced limits fail for repeats/blocks/cumulative totals. Direct import uses the bundled setting; the existing Worker path shares that importer. Browser interaction, standalone parser installation and full milestone gates were not rerun for this resource/configuration follow-up. No blockers. Next: save the scoped diff; rebuild/restart the running app to load the bundled configuration. Future config edits also require rebuild/restart. M11 completion/tag/evidence remain historical and unchanged.

## Layer diagnostics modal — 2026-10-12

The issue badge previously expanded Layer details, leaving diagnostic messages below geometry/source fields. It now opens a native modal directly; Layer diagnostics… is also available from the layer context menu. Errors/warnings include codes, messages and line/column when available, respecting the existing warning-display configuration. Copy to clipboard includes layer/source/archive identity and the displayed diagnostics, with success feedback and an automatically selected manual-copy fallback on unavailable/denied clipboard access. Close/Escape explicitly closes the dialog before unmount and restores the opener's focus.

PASS: 13 focused import/layer/menu DOM tests, root/web TypeScript, lint/styles, production build and both project formatters. The actual localhost invalid-unknown-parameter fixture opens a modal with UNKNOWN_COMMAND and UNSUPPORTED_GEOMETRY at line 4/column 1; Copy reports success, Escape dismisses and focus returns to the issue badge. Clipboard payload contents and denied-access fallback are verified by the DOM tests; native clipboard read-back was unavailable, so no native payload-content claim. Screenshot: artifacts/ui/layer-diagnostics.jpg. Initial test API mismatches (fireEvent.cancel and an unsupported exact role-query option) were corrected; native dismissal review exposed focus loss on unmount, fixed by explicit close/focus restoration. No geometry, fixture or completed milestone coverage change; full milestone gates were not rerun. Next: save this scoped UI follow-up on milestone/M11.

## Compact layers panel — 2026-10-11

Replaced repeated per-layer forms/buttons with a topmost-first 30px stack: visibility eye, colour swatch, selectable/renameable name and actionable issue badge. Shared selected-layer colour/opacity remain visible; source/type/geometry/attributes/diagnostics are in collapsible Layer details. Reused ContextMenu for layer actions, with rename, visibility, move/front/back, per-layer export and removal; exports use the header settings. ZIP options now open from the shared header in a native outside/Escape-dismissible popover. Sidebar narrows from 300 to 260px. Native name drag/drop uses before/after insertion cues, blank-list drops and edge scrolling; cancelled/foreign drags cannot reorder, file drops retain the import path. Arrow/Home/End selection, Alt+Up/Down order, F2 rename, Shift+F10/menu-key actions and adjacent selection/focus after removal are provided.

PASS: 45 focused layer-order/import/alignment/viewer/selection/menu tests, root/web TypeScript, lint/styles and production build. Independent F005/F006 reorder regression retains each layer/source/geometry identity and combined physical bounds. Current localhost in-app 1200x640 review passed actual native drag to front, context order limits, rename/focus, opacity, details and ZIP popover/Escape; camera attributes were exactly preserved. Reviewed screenshots: artifacts/ui/layers-panel.jpg and layers-context-menu.jpg. Initial drag DOM test failure came from jsdom's generic DragEvent omitting clientY; explicit MouseEvent-backed drag coordinates corrected the harness and native drag confirmed the implementation. A stale hot-reload viewport required a fresh page before actual fit/review; fresh page fit passed. Geometry, approved fixtures and completed milestone tags/receipts remain unchanged; full milestone and standalone parser-package gates were not rerun for this UI follow-up. Next: review/save this scoped uncommitted change on milestone/M11.

## Viewer context menu — 2026-10-11

Removed the redundant Viewer tools row, reclaiming 36px of preview height. View/Inspect/Measure menus remain; View now includes Pan. Right click on the canvas or Shift+F10/the Menu key opens an extensible action menu for fit, zoom, tools and crosshair. Arrow/Home/End navigation, disabled fit without artwork, checked tool states, viewport clamping and outside/Escape/focus/resize dismissal are implemented. Exact point coordinates moved into the measurement dock. PASS: 32 focused viewer/menu/selection/import DOM tests, web TypeScript, lint/styles and production build. Actual localhost in-app review verified right click, Shift+F10, Escape focus return and measurement activation/coordinate controls. Initial DOM failures were removed-toolbar test paths and checkmark-inclusive accessible names; corrected and rerun. Existing approved references and completed M11 evidence/tag remain unchanged; no full milestone rerun. Next: review/save the scoped uncommitted follow-up on milestone/M11.

## User-controlled viewport — 2026-10-11

Removed automatic camera fitting on match focus, geometry/import changes and canvas resize. The pattern dock remains visible in every mode so tool changes do not resize or shift the canvas. Match focus still highlights and updates coordinates. Only explicit Fit all/F, zoom and pan controls change the camera; imports now require an explicit fit when desired. PASS: 23 focused selection/import/viewer tests, web TypeScript and production build. Actual production in-app F045 returned six matches; import, result focus and all four tool changes retained exact camera attributes, with identical canvas bounds across modes. Explicit manual pan/zoom worked. Fresh scoped screenshots and independent ring probes recorded; broad engine/cancellation receipts remain historical. No full milestone rerun. Existing M10 tag retained. Next: scoped commit and local fast-forward to master, then stop.

## Match navigation and default tolerance — 2026-10-11

Clicking a result retains its cyan highlight, fits the camera to the complete matched geometry and updates the cursor/readout to that result's reference coordinates. Default matching tolerance doubled to 0.010 mm (10 µm); geometry/import/export tolerances and approved fixtures stay unchanged. PASS:22focused viewer/DOM tests, web TypeScript and production build. Actual in-app F045 finds6matches at the new default; clicking37.5° result frames it at95.40px/mm and updates the readout to X67.000/Y5.000. Scoped screenshots/fingerprint refreshed; hole sampling avoids the new coordinate crosshair. Broader matching-engine receipts remain historical. No full milestone rerun. Preserve the user-renamed master branch and existing M10 tag; next: scoped commit and local fast-forward, then stop.

## Match highlights and middle-button panning — 2026-10-11

Matches now have a high-contrast orange fill, focused matches a cyan fill, and the source retains its yellow outline; holes remain empty and exports are unchanged. Middle-button drag pans in Select, Measure, Inspect and Pan without changing selections, measurement points or inspection. Default autoscroll is prevented and multi-button release cannot leave a stuck drag. PASS:22focused DOM/viewer/import tests, web TypeScript and production build. Actual production in-app F045 returned6matches; orange/cyan highlights and ring holes were reviewed at1200×640 with no console errors. New screenshots/fingerprint refresh the viewer delta; unchanged-engine matching/cancellation cases remain explicitly historical. Native held-middle drag is not exposed by this browser API, so its motion contract is verified by DOM pointer tests rather than a claimed native drag. No full milestone rerun or modification features; preserve milestone/M10 tag. Next: scoped follow-up commit and fast-forward main, then stop.

## M10 final tolerance correction — 2026-10-11

A final independent4.9µm three-circle case exposed a feasible translation missed by a mean fit. Fixed precision-budget translation discs and floating-point intersections; added regression, with35focused tests/root TypeScript/production build PASS. Rebuilt/reloaded production and repeated every M10browser check, including the exact tolerance case, all arbitrary-angle/geometry-family matches and active cancellation. Fresh fingerprint, screenshots and independent ring samples PASS. The earlier14-gate pass remains historical; final completion will rerun gates against this corrected source. Next: correction checkpoint and guarded M10 completion, then stop.

## M10 guarded verification — 2026-10-11

All14 M10 gates PASS at eaff32e, with289unit tests, unchanged fingerprint, independent references/exports, parser package, layers and fresh in-app selection evidence. Completion will rerun the gates and preserve checkpoints on main with annotated milestone/M10. Fixed only a reference-review unit label:0.000001mm is1nm; numerical truth and source/DXF/image bytes stay unchanged, review checksum updated after independent Decimal conversion. Generator preserves approved references. Existing old-browser release CI receipts remain historical and require release refresh; the new selection CI gate does not replace them. Next: final report checkpoint and guarded completion, then stop before modifications.

## M10 UI and evidence checkpoint — 2026-10-11

Selection/matching works in the production in-app browser: any supported contour geometry, arbitrary rotations, marquee/Shift/Ctrl, keyboard item list, result focus and active-layer isolation. F045 returns6other matches; every F046 family matches37.5degrees. F0421000-circle/64-item pattern yields47matches; a separate ambiguous search cancelled while active and retained selection.34focused tests, strict root TypeScript, production build, lint, frozen reference hashes and fresh screenshot/fingerprint/independent ring-pixel evidence PASS. Saved screenshots: selection-overview/focus/compound. Prior browser receipts remain historical. Next: commit UI checkpoint and run guarded M10 completion; no modification features or later milestones.

## M10 geometry checkpoint — 2026-10-11

Core component selection and arbitrary-angle geometry matching implemented.73focused tests and package builds PASS;9workflow regressions PASS. Independent F045/F046 actual imports verify rotations, shape families, holes and compound pieces. Symmetry/overlap, mirroring and uncertainty/limits have regressions.1000-circle search exhaustively returns1934other adjacent pairs in111.57ms locally. Node ESM barrel cycle was corrected by preserving the old geometry implementation/comments in core.ts. DXF reference hashes now match canonical Git LF; unrelated ezdxf audit repeated, no physical truth changed. Next: viewer controls/Worker/results; no modifications.

## M10 reference checkpoint — 2026-10-11

Selection/matching implementation is authorised, with useful progress commits. Active branch milestone/M10 preserves M08 follow-ups; M09 release scope remains deferred. F045/F046 independent mathematical/DXF/flat-render review completed and approved before production geometry changes. Frozen hashes include the1nm coordinate allowance and quarantined original Gerbv LR disagreement. PASS: generator, analytical area checks, reference hashes/manifest, `pnpm test:reference`, lint and both formatters. Workflow regression suite is in progress. Next: fixture checkpoint, then geometry selection/matching. No modification features.

## Selection and pattern matching plan — 2026-10-11

PLANNED only. Andy requested a plan for marquee/Shift/Ctrl selection and geometry-based matching for any supported aperture geometry at arbitrary rotation. The scoped ExecPlan is [docs/SELECTION_AND_MATCHING_PLAN.md](SELECTION_AND_MATCHING_PLAN.md). It defines resolved connected artwork as selection items, active-layer search, complete boundary/hole verification, symmetry/overlap handling, Worker cancellation, independent fixtures and acceptance checks. Pad modifications and future features are deferred until Andy decides the next scope.

Documentation-only work: repository/source inspection and document/diff review; no implementation, reference approval or application/browser tests. Existing milestone completion states and coverage claims remain unchanged. Next: when implementation is requested, assign a separate milestone and independently validate the new fixtures before production changes.

## Deprecation warning display — 2026-10-11

Completed requested app-only configuration follow-up. Root `gerber.config.json` adds `hideDeprecationWarnings: true` (also defaults true when omitted). The layer panel hides known historical syntax/format, deprecated attributes/rectangular strokes and aperture/macro reassignment warnings; false restores display. All errors and other warnings remain visible. Raw import diagnostics and export reports retain every diagnostic; parser/interpreter options exclude the display flag. No geometry/reference change. Existing user edit to AGENTS.md is preserved.

PASS: `pnpm exec vitest run tests/unit/legacy-config.test.ts tests/unit/browser-flows.test.ts` (15 tests), `pnpm exec tsc -p apps/web/tsconfig.json --noEmit`, `pnpm lint`, and scoped `pnpm exec biome check apps/web/import/config.ts apps/web/app/page.tsx tests/unit/legacy-config.test.ts tests/unit/browser-flows.test.ts --write`. Browser smoke checks, production build and full milestone gates were not run for this local display change. Next: rebuild/restart the app to load the bundled config; no further implementation remains. Existing milestone tags remain unchanged.

## Repository formatting — 2026-10-11

Committed the requested AGENTS.md formatting rule first. Root `pnpm format` checked the application, workspace sub-libraries, examples, scripts and tests: 117 files already formatted. `.venv/Scripts/ruff.exe format .` reformatted all 21 tracked Python scripts. Ruff 0.17.0 was installed into the ignored local virtual environment with `uv pip install --python .venv/Scripts/python.exe ruff` because it was absent. Approved fixtures were unchanged.

PASS: `pnpm lint`, `pnpm format:check`, `.venv/Scripts/ruff.exe format --check .`, `pnpm test:reference`, `git diff --check`, and AST equality/compilation against HEAD for every tracked Python file. Browser checks/full milestone gates were not run for this formatting-only task. Next: save the formatting/report commit and fast-forward main, preserving existing milestone tags. No further milestone work is authorised.

**Status:** M11_COMPLETED
**Active milestone:** M11
**Last completed milestone:** M11
**Current branch:** master
**Last verified tag:** milestone/M11
**Last updated:** 2026-10-11 (Australia/Sydney)

## Current objective

Complete the authorised inspection and measurement scope in M11, with separate feature commits and guarded local integration into master. Stop after this milestone; M09 release work and artwork modifications remain deferred. Current feature outcomes and evidence are recorded in docs/milestones/M11.md.

## Implemented and verified

M05 provides grouped/per-layer DXF R2013 outlines and normal solid HATCH, exact CIRCLE/bulge paths, physical mm/in rescaling, model-space ownership/unique handles and deterministic distinct CAD layers. Independent 24-case references plus four A001 grouping combinations pass. OpenSCAD 2021.01 imported nested outlines with three loops and correct dimensions; it rejects HATCH, which is audited/read back by ezdxf. LibreCAD is stopped and must not be launched.

M06 provides macro codes 1/20/21/4/5/7, variables/arithmetic/local exposure, standard O/P/circular holes, nested blocks and contained polarity inversion, ordered repeat copies, loaded transforms with region exclusion, separated metadata dictionaries and immutable snapshots, typed standalone parser 0.2.0 and attribute inspection. Wrapped macro expressions and attribute-domain collisions were fixed after independent review. Thermal grouping preserves earlier macro material; already approximated block enlargement fails rather than exceeding tolerance.

## Test evidence

F020–F041 were mathematically specified, reviewed and frozen before production changes. Exact analytical SVG/DXF and separate ezdxf area/bounds calculations plus 22 gerbv flat-equivalent renders establish independent physical truth. Six original advanced gerbv sources reject or disagree and remain quarantined; no false original-renderer approval is claimed. All 11 official corpus programmes passed the recorded syntax/interpretation acceptance audit; this does not establish their numerical truth.

Passing focused checks: 42 advanced interpreter tests, six portable AST tests, four DOM flows, parser numeric/modal regressions, packed 0.2.0 independent installation/declarations/browser bundle, strict types and production builds; 22 SVG and 88 DXF independent read-backs. The full completion run passed 167 unit tests and every gate except audit-JSON formatting; formatting was corrected and lint passed. Final completion reruns all twelve gates. Final in-app checks cover advanced Workers, metadata display/scrolling, grouped inch HATCH downloads, active cancellation, refreshed F013/thermal physical pixel samples and 1200 x 640 layout. No browser console errors observed. Recorded evidence is fingerprinted and hashed; CLI validates it without launching another browser.

The 1000-flash stress Worker took 30319.90 ms and retained the independently expected 1000 components/zero holes/785.398163 mm². Controls remained responsive and cancellation retained existing layers. Cached draw timing 0.00 ms is timer precision, not a frame-time guarantee. OS file drag and reduced-motion preference emulation were not performed; actual DOM drop handlers and static animation-free reduced-motion rules are checked.

## Discoveries and limitations

An M05 review-metadata checksum recorded from CRLF bytes was corrected in d09a584 to canonical Git LF after an isolated checkpoint rebuild exposed it; physical truths and prior commits were unchanged. Documentation/test UTF-8 normalisation corrected legacy local encoding bytes. A temporary stash restore conflicted only in the milestone report; evidence was retained, the conflict resolved and the agent-owned stash removed after the implementation checkpoint.

Zero-size apertures, deprecated macro primitives, unsupported legacy/image commands and enlarging already approximated block boundaries remain explicit limitations. CAD GUI filled-HATCH interoperability is unclaimed. ZIP/batch classification and later hardening remain M07/M08 scope.

## Next exact action

Requested work is complete. Preserve the checkpoints and existing tags. Future numerical official-corpus/CAD/wide-sweep work is separately listed in the recovery ledger; do not rerun milestone:complete M08 or move its completed tag.

## Final identifier follow-up

M06 completion succeeded at 3c876d9 with twelve passing gates and 167 tests. A final numeric-boundary probe discovered aliasing of distinct macro variable IDs above 2^53. The separate follow-up uses exact decimal string identity, adds a regression tied to approved F001 truth and passes real Worker/browser verification. The tag and earlier commits remain unchanged. All twelve follow-up gates pass, including 168 unit tests, unchanged tested sources, independent references and final fingerprinted browser evidence. The verified correction is committed separately and main advances by fast-forward. Existing tags and prior checkpoints remain unchanged. Authorised M05/M06 work is complete; stop.

## M07 verified sections

fb6390d secures ZIP decoding and common import Workers with independent references; 1dbe000 adds attributes-first classification, overrides and cancellable batch exports. Final section fixes stale preset labels, adds six Worker lifecycle regressions and actual in-app evidence. Production build/types/lint and 32 focused tests passed; actual nested/malicious archive import, aligned mm/in/negative-coordinate layers, diagnostic report and independent downloaded XML/ezdxf read-backs pass. F013 pixels are refreshed. Full 13-gate completion is next, followed by M08. Geometry stress baseline still 30.32 s and is M08's measured optimisation target.

## M08 start

M07 completed e19dd9d with all 13 gates and annotated milestone/M07; checkpoints retained. Active M08 begins with independently reviewed F042-F044 stress/polarity references. Inkscape 1.4.4, Firefox 157.0.1 and OpenSCAD 2021.01 are available; no LibreCAD launch. Profile target is the recorded 30.32 s disjoint-grid Worker bottleneck. Next: partition conservative interaction groups and verify independent fixtures, then compatibility/property/resource/licence gates.

M08 partition implementation retains ordered polarity, exact boundaries and grid-near tangency checks; 31 geometry/hardening tests plus full advanced export references pass. Independent review prompted early aggregate input/output vertex budgets, now regression-tested. Node grid median 138.29 ms and annuli 71.46 ms. Production build/types precede checkpoint; compatibility/browser evidence follows. Fixture checkpoint e51a2d3 preserves frozen pre-implementation truth.

## M08 final compatibility evidence

Fresh local official corpus: 11 explicit supported classifications, syntax passes and source hashes; M06 audit retained separately. Six SVG cases pass actual in-app Chromium, Firefox 157.0.1 CLI and Inkscape 1.4.4 physical/coverage checks. OpenSCAD 2021.01 imports nested outline holes/island in mm; inch needs explicit 25.4 scale, its native HATCH support is absent. Filled geometry/units/layers pass independent ezdxf. Native CAD GUI NOT_RUN/unclaimed; known gerbv disagreements retained. No critical geometry/conformance failure is open in verified scope. Dependency and fixture audits are recorded in docs/COMPATIBILITY.md; CI adds recorded evidence/hardening gates.

Real Worker: 1000-circle grid 108.70 ms, correct 1000 components/zero holes; 500 annuli 78.90 ms, correct 500 holes. Fresh thermal/annulus physical samples pass. 1000 parser + 300 analytical rectangle + 500 archive mutation properties, descriptor validation, work bounds and curved repeats pass. Production build/types and full hardening gate pass. Final guarded completion will rerun all 14 gates before main/tag changes. Recorded cached draw 0.00 ms is timer precision; no frame-time or peak-RAM guarantee. Release-specific notice packaging/native GUI coverage remain M09 follow-up, not silently reported passes.

Final transport resource delta passed 19 ZIP/DOM tests and production build, then a real 40-input production picker confirmed 32 retained rows/eight skipped roots; a full workspace refused the subsequent ZIP before extraction. Final browser fingerprint and independent downloaded five-layer inch HATCH/CRC/report audit are recorded. Temporary servers/tabs were closed; prior user dev server was left intact. Next exact action: save scoped compatibility checkpoint and run all 14 M08 completion gates without editing sources during verification.

First M08 completion run stopped safely on a test-helper TypeScript error (13 gates passed, 210 unit tests passed, source fingerprint unchanged). The helper now accepts the actual ImportFile interface including optional ZIP arrayBuffer. No tag/main advance occurred and no production truth changed. Next: strict typecheck, separate test-fix commit, full 14-gate M08 retry.

## Legacy recovery ledger

See docs/LEGACY_IMPLEMENTATION_LEDGER.md for the full inventory/status and exact recovery path. Production remains unchanged. 26 independent draft cases are in tests/fixtures/legacy; some gerbv originals disagree with primary-spec semantics or require external context, so approval/registration is still pending. The generator corrected a draft small-circle area using independent ezdxf before approval. Next: finish independent review and freeze references, then implement config/reassignment/parser controls. Update the ledger regularly at every meaningful discovery/checkpoint.

## Legacy recovery/reference checkpoint

L001–L026 approved before new geometry, with flat equivalents, independent ezdxf/math, inspected gerbv imagery and recorded original disagreements. Recovery inventory is in docs/LEGACY_IMPLEMENTATION_LEDGER.md; active follow-up ExecPlan docs/milestones/M08-LEGACY.md. Parser/neutral section passes focused tests/standalone consumer; implementation remains incomplete. Next: config/reassignment and legacy geometry; no completed tag is moved.

Legacy config section: default-enabled reassignment plus file config shared with Worker/direct importer; private original file succeeds in CLI with warnings. Browser checks and remaining image/aperture/repeat legacy semantics remain pending. Recovery ledger records exact evidence and next actions.

Legacy aperture section passes80 focused tests against approved truth, with exact linear hulls and bounded curved sweeps; all224 preceding unit tests passed. Next: image transforms, negative frame, SR/modal/external wheel. Current details and checkpoints in recovery ledger.

Legacy image/state section implemented:26 approved cases,49 legacy tests,104 ezdxf reads and26 SVG comparisons pass;250 non-workflow tests pass. Required production/build/browser and15 guarded follow-up gates pending. Recovery ledger records modal D03 draft correction and remaining explicit wide-cap limitation.

Legacy final evidence: real default/strict/context Worker variants, originalprivatefile load/export, control/alignment/cancel checks and screenshotphysicalsamples pass; source/evidence fingerprint refreshed. Both shipped defaults and prior commits/tags preserved. All15 guarded follow-up gates are next; implementation is not declared complete until those pass.

Final parser safety correction rejects ambiguous G40/G41/G42 comment-prefix controls, preserving valid aliases.52legacytests/exports/package/build and actualWorkerdelta pass. Firstguardinterrupteddespite261unitpasses; final15gaterestartrequired. Recoveryledgerhasprecisecommands/evidence.

Omitted-axis MI/SF/OF identity grammar correction independently matchesF001/gerbv, passes53legacytests/exports/build andrealWorkercheck. Final15gatererun will verify thislastscopedcheckpoint; currentdetailsremaininrecoveryledger.

Final legacy verification: all15gates pass with unchanged tested sources/main and approved reference hashes. Privateoriginal loads in actualWorker; default/strict/context variants and final syntax safety checks pass. Ownedservers/tabs closed; no LibreCAD or remote push.


## Private paste sample correction — 2026-10-11

Completed file-only correction. User confirmed missing G04 terminators were accidental and requires malformed comments to stay rejected. Both comment lines were already corrected when reread; removed the remaining empty leading `*` line in the private file, preserving all subsequent bytes. No parser/geometry changes. Production build, six focused syntax tests, direct import and actual in-app Worker pass (1 imported/0 rejected;244components/6holes). Diagnostic copy with missing comment terminators still fails. Receipt, backup and screenshot remain ignored; details/hashes are in docs/LEGACY_IMPLEMENTATION_LEDGER.md. No further action required.


## Diagnostic React key collision — 2026-10-11

Repeated macro instantiations legitimately emit identical warning code/span/message triples. The layer JSX used that triple as its React key and collided. Each warning now includes its occurrence index within the immutable per-import diagnostic list; diagnostics are retained and the key stays stable through rename/visibility/reorder changes. A scoped lint explanation records why an index is appropriate here. No parser or geometry change.

Verification: six DOM import/control tests (including a new four-warning console-error regression) PASS; strict typecheck and production build PASS;13 DOM/viewer tests plus recorded fingerprint/image/physical-pixel checks PASS. Actual in-app production Worker retains both warnings from the private sample after rename/visibility updates, with244components/6holes and no console warnings/errors. Only the diagnostic-key delta was reviewed; earlier unchanged geometry/config/control evidence remains historical, explicitly recorded rather than rerun. Owned server/tab closed. An initial server start raced the unfinished build and lacked prerender-manifest.json; starting after build completion passed.

Completed: lint PASS; scoped buildable checkpoint and fast-forward main preserve all earlier commits and tags. No further action required. Full fifteen-gate milestone verification was not rerun for this local presentation fix.


## Standalone leading asterisk compatibility — 2026-10-11

COMPLETED. Bottom paste file failed solely on its leading empty `*` command. Removing it proved the remaining macro geometry already loads (374 components/0holes,459.6003654913432 mm²). Andy explicitly requests accepting that prefix in the app, while retaining required comment terminators. Restored only our earlier prefix removal after confirming all remaining bytes still match the ignored original backup.

Ucamco2026.05 §3.3 requires non-empty words before `*`; the prefix is a non-standard compatibility exception. Accept only before the first command, emit LEGACY_SYNTAX warning, retain raw/span as an empty comment AST node. Modern-only `allowLegacySyntax:false` rejects it. Empty commands later, missing G04 terminators, unknown geometry and resource truncation remain fatal. No geometry/golden change. Approved F001 independently establishes unchanged bounds/area/topology; string/byte/spans/direct-import/strict/negative regressions pass. Next: full unit/package/types/build and actual original-file Worker check, refresh scoped evidence, format both workspaces/Python before checkpoint.


Completion: all266 unit tests,55 focused legacy tests,13 DOM/viewer tests, packed offline Node/declarations/isolated-browser parser consumer, strict types, production build, lint, approved reference hashes/analytical checks,26 independent SVG comparisons and104 DXF readbacks PASS. Final in-app production Worker: project-local original bottom paste with leading `*` loads374components/0holes/459.600365mm² in54.00ms; approved F001 prefix loads exact bounds/pi/1component/0holes in6.70ms; missing comment terminator remains rejected, per-layer exports disabled. No console warnings/errors. Private screenshot/backup remain ignored. No customer-folder access after Andy's project-only instruction; test temporary repositories/consumers stayed under artifacts/verification-temp. Owned server/tab closed.

Final source fingerprint:941572b746e7fcb4294f595543dad6e8594099ef688218d4d512ac6a2f86a70d. First lint attempt found import ordering only; corrected and rerun PASS. Interrupted verification is not claimed as a pass; the complete project-local rerun passed. Only leading-star parser delta is newly browser-reviewed; earlier unaffected reference/config/control screenshots are retained as explicitly historical evidence. Existing fifteen-gate completion receipt/tags remain unchanged. Implementation COMPLETE. Save the separate buildable checkpoint on milestone/M08; defer main advancement while the unrelated concurrent AGENTS.md testing-policy edit remains uncommitted. Preserve that user edit and all previous commits/tags. No further implementation or testing remains.

## M11 inspection — menu checkpoint, 2026-10-11
Authorised inspection/measurement features underway on milestone/M11, with one writer and separate feature commits. Compact accessible viewer menus added; 11 focused DOM tests and web types PASS. See docs/milestones/M11.md. Next: accurate source provenance and item inspection. M10 tag unchanged; M09 deferred.

## M11 inspection and measurement — 2026-10-11
All requested features are implemented in separate commits: compact menus; explicit immutable source provenance; item/source inspection and overlap cycling; snapped/centre/cross-layer distances; bounded analytic clearance Worker; labelled copyable pins; related D-code/net/component operands. Numeric coordinate entry remains exact, camera/dock stable, long details expandable. Fresh production in-app review passed all 11 scoped checks at 1200×640, with 4/2.8/0/5mm independent dimensions, reviewed screenshots and no console errors. First broad unit run found three regressions; corrected and 32 affected tests/root types/build/lint PASS. Guarded M11 gates and local master integration are next; prior milestone browser receipts remain historical. No remote execution/push or worktrees.

## Point-contact diagnostics checkpoint — 2026-10-12

Point-tangency failures now identify the world-mm contact coordinate, both resolved contour numbers and the 1 nm clipping grid. These are resolved boundary identities, not source command numbers. No geometry admission changed. PASS: pnpm build:packages and geometry unit suite (21 tests). Existing comments preserved. Next: independently prepare/review point-contact fixtures, then implement safe separate outer contours and verify selection/preview/SVG/DXF; unsafe hole contacts remain explicit failures pending independent support.
## Independent point-contact fixture checkpoint — 2026-10-12

Approved F053–F057 before feature implementation: corner squares, separate rings with holes, nested corner islands, rejected outer/hole contact and ordered clear cutting the contact. Independent Decimal shoelace areas, ezdxf closed-polyline readback/AUDIT and gerbv 2.13.0 source acceptance plus all five reviewed PNGs agree. Exact mathematics, component semantics, scope and evidence recorded in docs/reference-fixtures/POINT-CONTACTS.md; manifest freezes source/reference/review hashes. Existing approved bytes unchanged. PASS: reference preparation and pnpm test:reference. Next: admit sibling outer contour point contacts; retain unsafe hole-contact failures; verify geometry, selection, Canvas/SVG and unrelated DXF readback.
## Favicon lint repair checkpoint — 2026-10-12

Point-contact follow-up verification exposed the existing favicon's missing SVG title. Added the accessible Gerber Studio title without changing its artwork. This is staged separately from the in-progress geometry feature. PASS: scoped Biome check for icon.svg; whole-project pnpm/Python formatting and format checks. Initial whole-project lint also found the new test import ordering, corrected in the separate geometry work. Next: finish point-contact integrated verification and feature commit.

## Safe point-contact geometry feature — 2026-10-12

Replaced blanket shared-vertex failure with final PolyTree topology checks: strictly simple sibling material outer loops at equal depth and identical parent may share vertices, retaining separate closed contours/material interiors/selection items. Hole/ancestor contacts and repeated vertices within a contour remain fatal, now with coordinates, contour numbers/depths and grid. No artificial bridge/gap, unsafe preview fallback or tolerance repair. Approved F053/F054/F055/F057 pass; F056 remains a documented rejection. Added pnpm test:contacts and independent production export verifier; updated coverage and ADR. Existing comments preserved.

PASS: package build; 40 focused geometry/hardening/contact tests; full Vitest 34 files/388 tests (189.53 s); root/web TypeScript; pnpm lint (five existing informational suggestions); production pnpm build; pnpm test:reference; pnpm test:geometry including 13 previous independent SVG/DXF and six arc-compatibility comparisons; pnpm test:contacts including 8 exact independent SVG artwork raster/dimension comparisons and 16 unrelated DXF mm/in outline/HATCH closed-boundary/area/unit/AUDIT readbacks; whole-project pnpm/Python formatting and format checks; diff review. Fresh production in-app File > Open/Worker import of F054 retained 2 items, 2 clear holes, exact (0,0)–(8,8) mm bounds and fitted corner contact; no console warnings/errors. Reviewed screenshot: artifacts/ui/point-contact-rings.png. The hidden Choose files control did not produce a chooser event; File > Open worked, so no hidden-control activation claim. Initial test probes incorrectly sampled ring-hole centres/contact points, and import-test API assumptions were corrected; initial tsx inline exploration required ESM, export checker removed an invalid colour option and reduced excessive SVG raster density. Initial lint's pre-existing favicon title issue was fixed separately. No unresolved failures. Parser packaging/full milestone/native CAD HATCH checks were not repeated for this geometry follow-up; original completed receipts/tags unchanged. Next: commit this scoped feature, then default diagnostics to errors and distinguish error/warning-only layer symbols as requested. Original private input has not been provided or tested.
