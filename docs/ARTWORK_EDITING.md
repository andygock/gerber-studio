# Resolved artwork editing

Authorised by Andy on 12 October 2026. Copy/cut/paste and copy/move to a new layer operate on selected connected resolved items, not original Gerber aperture definitions. Retain absolute millimetre coordinates, exact contours, holes and immutable geometry. Edited layers export through the existing SVG/DXF paths; original imported Gerber text is retained as historical source only. No modified Gerber generation.

## Independent expectations established before implementation

Reuse unchanged approved references and their independent mathematical SVG/DXF/reader evidence: M00 F004 (64 square outer area minus 16 square hole = 48 mm²); M03 F014 (100 outer minus 36 hole plus 4 island = 68 mm²). Copying F004 retains one hole and area 48; cutting its only item leaves empty artwork. F014 outer-only selection has area 64, one hole, one component; island-only selection has area 4, zero holes and one component with a root parent, even when the original ancestor is absent. Moving either group conserves total area 68 and exact coordinates. F019 comprises two disjoint 2 × 2 squares separated by 0.001 mm: transferring one retains the gap and each area 4. Approved F012 overlaps two 4 × 4 squares: a repeated paste is an idempotent material union, never even-odd cancellation. Parent ownership follows the original canonical tree when taking a subset; missing ancestors are skipped and depth is recalculated. Copying source comments/commands is not required to establish geometry truth.

References: docs/reference-fixtures/M00-REVIEW.md, M03-REVIEW.md and frozen manifest. No new fixture bytes or approvals required for this operation on existing approved truth. Independent evidence is separate from application output. Selection failures, stale geometry, missing topology, clipping limits and layer capacity must preserve the current board/clipboard. Session clipboard contains immutable resolved artwork, usable within this app session. Paste retains physical placement and resolves material union against the target.

## Delivery checkpoints

1. Dense match table and shared ordered multi-selection (complete).
2. Exact resolved-item copy/cut, context menus and Ctrl/Command+C/X (complete).
3. Empty new layers and Ctrl/Command+V/context-menu paste (complete).
4. Atomic copy/move to new layer (complete).

Run focused regressions, type checks and appropriate SVG/DXF checks; final production build and local authorised in-app interaction review. Whole-project pnpm and Python formatting before each commit. Commit each checkpoint separately on master.

Final verification: 425 applicable tests, types/lint/build/reference/export checks and actual production in-app flows pass. Native clipboard events are handled as well as keydown; see tests/e2e/artwork-editing-browser-evidence.json. All checkpoints are separate local master commits. Clipboard artwork stays within the session; original Gerber is historical source after an edit, and SVG/DXF use the edited shared geometry.

## Undo and redo

Geometry edits and layer creation retain up to 100 immutable transactions. Ctrl/Command+Z undoes; Ctrl/Command+Shift+Z redoes; the Edit menu exposes both. Clipboard changes are independent. Names, colours and other display changes are retained. A new edit discards the redo branch; successful imports and manual layer deletion reset the history. Undoing a move removes its destination and restores the source in one step. Session history does not persist across reloads.
