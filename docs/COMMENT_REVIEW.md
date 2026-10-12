# TypeScript and CSS comment review — 2026-10-13

Reviewed all **180 tracked source files: 168 TypeScript/TSX/declaration files and 12 CSS files**. `git ls-files` and `rg --files` agree on the complete inventory. Added 298 comment lines across 108 files relative to HEAD `129eac2`. Files without additions were still reviewed; self-describing declarations/assertions and accurate existing comments were retained without narration or a comment quota.

Scope includes application code, workspace packages, Workers, scripts, tests, examples and root TypeScript configuration. Python source was excluded and no Python file was edited or formatted. Generated dependency/build trees are outside source scope; the tracked Next.js declaration is explicitly retained below.

Three read-only assistants reviewed independent package/CSS, script and test areas. The parent reviewed proposed insertions against their source, refined inaccurate proposed numerical descriptions, retained sole ownership of source edits and performed final integrated verification.

## Verification

- PASS: exact inventory coverage for all 180 files.
- PASS: identical comment-stripped TypeScript syntax trees and emitted JavaScript against both the starting source snapshot and current HEAD. Declaration files use syntax-tree comparison.
- PASS: identical minified CSS from esbuild with comments removed against both baselines.
- PASS: every original source line, accurate comment and blank line remains in order; only comment lines were inserted.
- PASS: `pnpm format`, `pnpm format:check`, `pnpm lint` (five pre-existing informational suggestions), `pnpm typecheck` and `git diff HEAD --check`.
- SKIPPED: functional suites, production web build and browser runs, because unchanged runtime/CSS output was directly verified. No new milestone or native evidence claim.

The semantic checker uses TypeScript `createSourceFile`/`createPrinter(removeComments)` and `transpileModule` (ESNext, React JSX, comments removed), plus esbuild CSS transformation (`minify`, `legalComments: none`). Source SHA-256 values and comparison outcomes are recorded in [comment-review-verification.json](comment-review-verification.json). Existing browser receipts retain their historical fingerprints; this pass does not refresh or claim those checks.

An intermediate temporary formatting helper used an incorrect Windows text encoding; it was corrected and the affected text restored. The final comparisons passed after correction. No original comments were removed or substantially rewritten.

## Existing coverage observations

- `tests/unit/zip.test.ts` names ZIP64 in a test title, but its existing byte mutations cover corruption, flags/EOCD and byte caps rather than the ZIP64 sentinel branches. An accurate comment now records that gap; no assertions or behaviour were changed.
- The standalone parser example calls `parseGerber` on invalid input without asserting the result. That call does not establish diagnostic coverage; the new comment describes only its actual source-span assertion.

## Per-file audit

| File | Review outcome | Context checked |
| --- | --- | --- |
| `apps/web/app/globals.css` | Added purpose/contract/reasoning comments | Session publication, desktop workspace and document defaults |
| `apps/web/app/layout.tsx` | Added purpose/contract/reasoning comments | Session publication, desktop workspace and document defaults |
| `apps/web/app/page.module.css` | Added purpose/contract/reasoning comments | Session publication, desktop workspace and document defaults |
| `apps/web/app/page.tsx` | Added purpose/contract/reasoning comments | Session publication, desktop workspace and document defaults |
| `apps/web/artwork/PatternPreview.tsx` | Added purpose/contract/reasoning comments | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/artwork/ReplacementPanel.module.css` | Added purpose/contract/reasoning comments | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/artwork/ReplacementPanel.tsx` | Added purpose/contract/reasoning comments | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/artwork/dxf.ts` | Added purpose/contract/reasoning comments | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/artwork/geometry.ts` | Added purpose/contract/reasoning comments | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/artwork/history.ts` | Added purpose/contract/reasoning comments | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/artwork/layers.ts` | Added purpose/contract/reasoning comments | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/artwork/operations.ts` | Reviewed; existing explanation or self-describing code retained | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/artwork/replacement-worker.ts` | Added purpose/contract/reasoning comments | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/artwork/replacement.ts` | Added purpose/contract/reasoning comments | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/artwork/types.ts` | Added purpose/contract/reasoning comments | Immutable editing snapshots, physical placement, admission and operation replay |
| `apps/web/export/ExportSettingsDialog.module.css` | Added purpose/contract/reasoning comments | Export settings, byte limits, packaging and Worker ownership |
| `apps/web/export/ExportSettingsDialog.tsx` | Added purpose/contract/reasoning comments | Export settings, byte limits, packaging and Worker ownership |
| `apps/web/export/batch.ts` | Reviewed; existing explanation or self-describing code retained | Export settings, byte limits, packaging and Worker ownership |
| `apps/web/export/worker.ts` | Reviewed; existing explanation or self-describing code retained | Export settings, byte limits, packaging and Worker ownership |
| `apps/web/import/archive-worker.ts` | Added purpose/contract/reasoning comments | File-local parsing, archive budgets, scheduling, cancellation and diagnostics |
| `apps/web/import/archive.ts` | Added purpose/contract/reasoning comments | File-local parsing, archive budgets, scheduling, cancellation and diagnostics |
| `apps/web/import/board.ts` | Reviewed; existing explanation or self-describing code retained | File-local parsing, archive budgets, scheduling, cancellation and diagnostics |
| `apps/web/import/classification.ts` | Reviewed; existing explanation or self-describing code retained | File-local parsing, archive budgets, scheduling, cancellation and diagnostics |
| `apps/web/import/config.ts` | Added purpose/contract/reasoning comments | File-local parsing, archive budgets, scheduling, cancellation and diagnostics |
| `apps/web/import/contracts.ts` | Added purpose/contract/reasoning comments | File-local parsing, archive budgets, scheduling, cancellation and diagnostics |
| `apps/web/import/progress.ts` | Added purpose/contract/reasoning comments | File-local parsing, archive budgets, scheduling, cancellation and diagnostics |
| `apps/web/import/worker.ts` | Reviewed; existing explanation or self-describing code retained | File-local parsing, archive budgets, scheduling, cancellation and diagnostics |
| `apps/web/import/zip.ts` | Added purpose/contract/reasoning comments | File-local parsing, archive budgets, scheduling, cancellation and diagnostics |
| `apps/web/layers/DiagnosticsDialog.module.css` | Added purpose/contract/reasoning comments | Paint/display ordering, multi-selection, drag payloads and focus restoration |
| `apps/web/layers/DiagnosticsDialog.tsx` | Added purpose/contract/reasoning comments | Paint/display ordering, multi-selection, drag payloads and focus restoration |
| `apps/web/layers/LayersPanel.module.css` | Added purpose/contract/reasoning comments | Paint/display ordering, multi-selection, drag payloads and focus restoration |
| `apps/web/layers/LayersPanel.tsx` | Added purpose/contract/reasoning comments | Paint/display ordering, multi-selection, drag payloads and focus restoration |
| `apps/web/layers/order.ts` | Reviewed; existing explanation or self-describing code retained | Paint/display ordering, multi-selection, drag payloads and focus restoration |
| `apps/web/next-env.d.ts` | Reviewed; retained generator-owned file | Next.js generated type references and explicit do-not-edit instruction |
| `apps/web/next.config.ts` | Reviewed; self-describing configuration retained | Single explicit poweredByHeader setting |
| `apps/web/selection/ordered.ts` | Added purpose/contract/reasoning comments | Displayed-order ranges and modifier semantics |
| `apps/web/viewer/ContextMenu.module.css` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/ContextMenu.tsx` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/CoordinateField.tsx` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/HighlightLegend.module.css` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/HighlightLegend.tsx` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/InspectorPanel.module.css` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/InspectorPanel.tsx` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/MeasurementPanel.tsx` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/MenuBar.module.css` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/MenuBar.tsx` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/PatternPanel.module.css` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/PatternPanel.tsx` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/PinnedMeasurements.tsx` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/Viewer.module.css` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/Viewer.tsx` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/camera.ts` | Reviewed; existing explanation or self-describing code retained | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/clearance-worker.ts` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/clearance.ts` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/inspection.ts` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/matching-worker.ts` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/measurements.ts` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/pinned-measurements.ts` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/selection-highlight.ts` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/selection.ts` | Reviewed; existing explanation or self-describing code retained | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/useClearance.ts` | Reviewed; existing explanation or self-describing code retained | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/viewer/usePatternSelection.ts` | Added purpose/contract/reasoning comments | World-mm/CSS-pixel queries, state ownership, interaction and accessible presentation |
| `apps/web/workers/clearance.ts` | Added purpose/contract/reasoning comments | Pure job dispatch, structured messages, transfers and terminal results |
| `apps/web/workers/export.ts` | Added purpose/contract/reasoning comments | Pure job dispatch, structured messages, transfers and terminal results |
| `apps/web/workers/gerber.ts` | Added purpose/contract/reasoning comments | Pure job dispatch, structured messages, transfers and terminal results |
| `apps/web/workers/matching.ts` | Added purpose/contract/reasoning comments | Pure job dispatch, structured messages, transfers and terminal results |
| `apps/web/workers/protocol.ts` | Added purpose/contract/reasoning comments | Pure job dispatch, structured messages, transfers and terminal results |
| `apps/web/workers/replacement.ts` | Added purpose/contract/reasoning comments | Pure job dispatch, structured messages, transfers and terminal results |
| `apps/web/workers/zip.ts` | Added purpose/contract/reasoning comments | Pure job dispatch, structured messages, transfers and terminal results |
| `examples/parser-consumer/index.ts` | Added purpose/contract/reasoning comments | Standalone parser API usage and source-span contract |
| `packages/exporter-dxf/src/index.ts` | Added purpose/contract/reasoning comments | Drawing units, layer names, HATCH parity and exact bulges |
| `packages/exporter-svg/src/index.ts` | Reviewed; existing explanation or self-describing code retained | Physical dimensions, XML text and layer-local hole parity |
| `packages/geometry/src/core.ts` | Added purpose/contract/reasoning comments | Canonical topology, analytic curves, clipping budgets and bounded queries |
| `packages/geometry/src/index.ts` | Added purpose/contract/reasoning comments | Canonical topology, analytic curves, clipping budgets and bounded queries |
| `packages/geometry/src/interactions.ts` | Reviewed; existing explanation or self-describing code retained | Canonical topology, analytic curves, clipping budgets and bounded queries |
| `packages/geometry/src/matching.ts` | Added purpose/contract/reasoning comments | Canonical topology, analytic curves, clipping budgets and bounded queries |
| `packages/geometry/src/selection.ts` | Added purpose/contract/reasoning comments | Canonical topology, analytic curves, clipping budgets and bounded queries |
| `packages/gerber-interpreter/src/apertures.ts` | Added purpose/contract/reasoning comments | Modal semantics, decimal predicates, source closure and aperture compilation |
| `packages/gerber-interpreter/src/arcs.ts` | Reviewed; existing explanation or self-describing code retained | Modal semantics, decimal predicates, source closure and aperture compilation |
| `packages/gerber-interpreter/src/coordinates.ts` | Reviewed; existing explanation or self-describing code retained | Modal semantics, decimal predicates, source closure and aperture compilation |
| `packages/gerber-interpreter/src/index.ts` | Added purpose/contract/reasoning comments | Modal semantics, decimal predicates, source closure and aperture compilation |
| `packages/gerber-interpreter/src/legacy.ts` | Added purpose/contract/reasoning comments | Modal semantics, decimal predicates, source closure and aperture compilation |
| `packages/gerber-interpreter/src/options.ts` | Reviewed; existing explanation or self-describing code retained | Modal semantics, decimal predicates, source closure and aperture compilation |
| `packages/gerber-interpreter/src/regions.ts` | Added purpose/contract/reasoning comments | Modal semantics, decimal predicates, source closure and aperture compilation |
| `packages/gerber-parser/src/index.ts` | Reviewed; existing explanation or self-describing code retained | Syntax-only API, lossless spans, bounded diagnostics and token admission |
| `packages/gerber-parser/src/parse.ts` | Added purpose/contract/reasoning comments | Syntax-only API, lossless spans, bounded diagnostics and token admission |
| `packages/renderer/src/index.ts` | Reviewed; existing explanation or self-describing code retained | Immutable path cache, shared world transform and hole filling |
| `packages/shared/src/index.ts` | Added purpose/contract/reasoning comments | Physical/document contracts and immutable provenance snapshots |
| `playwright.config.ts` | Added purpose/contract/reasoning comments | Test discovery and browser execution policy |
| `scripts/audit-official-advanced.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-advanced-browser-pixels.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-advanced.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-arc-compatibility.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-browser-evidence.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-browser-pixels.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-compatibility-evidence.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-dxf-production.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-exports.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-geometry.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-hardening-browser-pixels.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-hardening.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-inspection-browser.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-legacy-browser-evidence.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-legacy.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-official-syntax.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-parser-package.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-point-contacts.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-replacement-browser.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-replacement.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-selection-browser.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-selection-references.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-styles.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/check-svg-viewer.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/milestone.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/not-implemented.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/prepare-compatibility.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/profile-file.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/profile-import.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/python.ts` | Reviewed; existing explanation or self-describing code retained | Local verification scope, provenance, subprocess limits and measurement contracts |
| `scripts/reference/audit-parser.ts` | Added purpose/contract/reasoning comments | Independent evidence, frozen approvals, source hashes and local review tooling |
| `scripts/reference/check-m06-references.ts` | Added purpose/contract/reasoning comments | Independent evidence, frozen approvals, source hashes and local review tooling |
| `scripts/reference/m03-render.ts` | Added purpose/contract/reasoning comments | Independent evidence, frozen approvals, source hashes and local review tooling |
| `scripts/reference/render.ts` | Added purpose/contract/reasoning comments | Independent evidence, frozen approvals, source hashes and local review tooling |
| `scripts/reference/review-arcs.ts` | Added purpose/contract/reasoning comments | Independent evidence, frozen approvals, source hashes and local review tooling |
| `scripts/reference/review-sheet.ts` | Reviewed; existing explanation or self-describing code retained | Independent evidence, frozen approvals, source hashes and local review tooling |
| `scripts/reference/run-python.ts` | Added purpose/contract/reasoning comments | Independent evidence, frozen approvals, source hashes and local review tooling |
| `scripts/reference/update-draft-hashes.ts` | Reviewed; existing explanation or self-describing code retained | Independent evidence, frozen approvals, source hashes and local review tooling |
| `scripts/reference/verify.ts` | Added purpose/contract/reasoning comments | Independent evidence, frozen approvals, source hashes and local review tooling |
| `scripts/verify-milestone-follow-up.ts` | Added purpose/contract/reasoning comments | Local verification scope, provenance, subprocess limits and measurement contracts |
| `tests/style-modules.d.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/advanced-parser.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/advanced.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/arc-compatibility.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/arc-contour-compatibility.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/archive-worker.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/artwork-editing.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/batch.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/browser-flows.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/clearance-worker.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/clearance.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/dxf.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/exposure-limits.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/field-order-compatibility.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/foundation.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/geometry-performance.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/geometry.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/grid-stability.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/hardening.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/hole-contacts.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/import-progress.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/inspection-provenance.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/inspection.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/interaction-index.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/layer-order.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/legacy-config.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/legacy-geometry.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/legacy-parser.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/legacy-state.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/macro-contour-compatibility.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/matching-worker.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/matching.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/measurements.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/menu-bar.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/milestone.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/parallel-import.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/parser-contract.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/pinned-measurements.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/point-contacts.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/region-integrity.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/selection-flows.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/selection.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/stencil-dxf.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/stencil-flows.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/stencil-replacement.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/stencil-worker.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/touching-holes.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/vertical-slice.test.ts` | Reviewed; existing explanation or self-describing code retained | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/viewer.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `tests/unit/zip.test.ts` | Added purpose/contract/reasoning comments | Assertion intent, independently authored expectations, harness limits and regression scope |
| `vitest.config.ts` | Added purpose/contract/reasoning comments | Test discovery and browser execution policy |
