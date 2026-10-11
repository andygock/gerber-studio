# M08 follow-up: complete legacy Gerber compatibility

## Selection and matching planning handover — 2026-10-11

Andy requested a separate plan for geometry-based marquee/Shift/Ctrl selection and arbitrary-rotation matching. [Selection and matching ExecPlan](../SELECTION_AND_MATCHING_PLAN.md) is PLANNED only; no production changes, new fixture approvals or feature tests were performed. M08 legacy completion and its evidence remain unchanged. Future implementation needs an assigned milestone and independently reviewed fixtures; stop after selection/matching before considering modifications.

## Deprecation warning display — 2026-10-11

Completed app-only `hideDeprecationWarnings` flag in root config, default true (including omission). A validated display flag filters known deprecation warnings in the layer panel only; false restores them. Other warnings and every error stay visible, and export reports retain full diagnostics. Interpreter/parser semantics and fixtures are unchanged. Configuration documentation records scope and rebuild/restart requirement.

PASS: focused config/DOM suites (15 tests), web TypeScript check, lint and scoped Biome formatting. Browser smoke checks, production build and full milestone gates NOT_RUN for this local presentation change. Next: rebuild/restart for bundled settings. Preserve existing AGENTS.md user edit and completed tags; no additional implementation required.

## Formatting maintenance — 2026-10-11

User requested a separate instruction commit followed by repository formatting and a second commit. AGENTS.md now requires root `pnpm format`, including all workspace sub-libraries, and Ruff formatting for Python before every commit. Biome found all 117 files already formatted; Ruff 0.17.0 reformatted 21 tracked Python scripts. PASS: lint, both formatting checks, independent AST equality/compilation for all tracked Python files, reference manifest/checksum and analytical reproducibility checks, and diff whitespace checks. No fixture or Python behaviour changed. Full milestone/browser gates were not rerun for formatting alone. Next: commit this maintenance checkpoint and fast-forward main without changing tags; legacy scope remains complete.

**State:** COMPLETED
**Branch:** milestone/M08; one checkout/one writer
**Base:** bd951d3 main / annotated milestone/M08; preserve tag and all existing commits
**Authorised:** Andy requests all legacy/deprecated syntax, macro reassignment configurable and enabled by default.

## Outcome and scope

Recognise and interpret the complete Ucamco 2026.05 chapter 8 inventory: G54/G55/G70/G71/G90/G91/G74, M00/M01; AS/IN/IP/IR/LN/MI/OF/SF; trailing/incremental/older precision, standard rectangular holes and rectangular-aperture strokes, macro codes 2/22/6, modal/combined operations, spelling variants, old SR conventions and deprecated attributes. Preserve aperture/coordinate distinction for MI/SF and fixed transform order. Keep unknown geometry-changing commands fatal. Add explicit compatibility diagnostics for known invalid historical aliases (ICAS, N2 and explicit decimal formats), never arbitrary ignored commands. Standard Gerber requires external format/unit/aperture context; IPNEG requires explicit finite crop bounds because its plane is unbounded. Both contexts will be expressible in config/API and diagnosed when absent.

Root gerber.config.json controls allowMacroVariableReassignment (default true); standalone interpreter accepts explicit options without file-system/config dependencies. Both direct import and Worker use the same configuration. Strict false-flag retains current redefinition rejection. Preserve standalone reusable parser; additive typed AST/version/changelog/package import checks.

## Independent truth before production

- [x] Freeze authored analytical fixtures for each geometry family and state transition, with specification derivation, unrelated ezdxf/gerbv validation, reviewer/date/hashes; no production-generated expectations.
- [ ] Keep private supplied board outside Git. Its original source is the final local acceptance example, not a self-approved golden.

## Sections

- [x] Config/reassignment and typed parser/neutral legacy controls; buildable checkpoints f29d1d4 and following config commit.
- [x] Coordinate-only transformations, negative finite-frame compositing, rectangular holes/strokes and old primitives; buildable checkpoint.
- [x] Remaining SR/modal/headerless compatibility, regressions, documentation and real UI evidence; buildable checkpoint.
- [x] Full M08 follow-up checks plus dedicated legacy suite, source/log fingerprints and scoped commits; fast-forward main without moving milestone/M08.

## Verification

Run focused parser/interpreter/config tests during development. Required final checks: all existing fourteen M08 gates plus test:legacy; standalone package pack/install/browser bundle; independent physical bounds/areas/holes across SVG/DXF; current browser evidence including the unmodified supplied board. No LibreCAD, no remote commands/push, no worktrees. Existing approved fixture bytes remain unchanged. Independent tool disagreements are recorded, not silently rebaselined.

## Decisions and discoveries

Read-only primary-spec audit found 30+ historical features. MI/SF apply to coordinate data only, excluding aperture dimensions and repeat offsets. IR rotates all artwork. AS is output-device axes metadata and does not alter computer-to-computer image geometry. IPNEG is the complement over an unbounded plane: finite output needs caller-configured bounds, never guessed manufacturing extents. Configured external aperture tables solve headerless Standard Gerber without assuming units/format.

## Evidence and next action

Production unchanged. Next: author and independently validate reference cases, then implement config/parser section.

## Recovery ledger

Maintain docs/LEGACY_IMPLEMENTATION_LEDGER.md at each checkpoint, stopping point and material discovery. It records the complete command inventory, constraints, provisional configuration, all draft reference cases, external disagreements and precise recovery actions. Treat that ledger as the detailed resumable companion to this ExecPlan.

Reference checkpoint: L001–L026 approved with independent mathematics/ezdxf/gerbv flat expansions and quarantines; manifest check passes. Parser/neutral code verification in progress; see recovery ledger.

Config checkpoint: build/types/lint and 67 focused tests pass; original private input loads in CLI. Geometry semantics and full/browser follow-up still outstanding.

Aperture subsection: rectangular holes/strokes and primitives2/22/6 pass80 focused tests plus production build/types. Shared legacy coordinate helper prepared, but image coordinate mapping has not yet been enabled. Next image/state section remains incomplete.

State section implements approved image transforms/framed negatives/legacy SR/modality/external wheel. All26 cases plus49 legacy tests/104 unrelated DXF reads and26 SVG comparisons pass;250 non-workflow tests pass. Full/browser follow-up remains required.

Final browser/default/strict/context experiments pass, originalprivatefile loads on finalbuild, screenshots/image hashes and independentnegativeCanvas samples recorded.51dedicated legacy tests/104DXF/26SVG reads pass; production types/build/lint pass. Exact defaults restored; ownedprocessesclosed. Next: guarded fifteen-gate follow-up with frozen sources and scoped final integration.

## Completion evidence

All15guarded gates pass at3a02bb7:263unit tests,53dedicatedlegacy tests,26independentSVG and104DXF comparisons. Source fingerprint unchanged during verification; all log hashes checked. Versioned receipt: tests/compatibility/m08-legacy-verification.json. Final report-only commit advances main by fast-forward; all earlier checkpoints and completed tags remain unchanged. Future limits and recovery actions are in the ledger.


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
