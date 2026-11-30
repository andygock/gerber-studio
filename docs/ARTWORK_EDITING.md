# Resolved artwork editing

Copy, cut, paste and transfer to a new layer operate on selected connected artwork. They retain absolute millimetre coordinates, exact contours and holes. Exports use the edited geometry. The application retains the original imported Gerber text as source history.

## Independent expectations established before implementation

Reuse unchanged approved references and their independent mathematical SVG/DXF/reader evidence: M00 F004 (64 square outer area minus 16 square hole = 48 mm²); M03 F014 (100 outer minus 36 hole plus 4 island = 68 mm²). Copying F004 retains one hole and area 48; cutting its only item leaves empty artwork. F014 outer-only selection has area 64, one hole, one component; island-only selection has area 4, zero holes and one component with a root parent, even when the original ancestor is absent. Moving either group conserves total area 68 and exact coordinates. F019 comprises two disjoint 2 × 2 squares separated by 0.001 mm: transferring one retains the gap and each area 4. Approved F012 overlaps two 4 × 4 squares: a repeated paste is an idempotent material union, never even-odd cancellation. Parent ownership follows the original canonical tree when taking a subset; missing ancestors are skipped and depth is recalculated. Copying source comments/commands is not required to establish geometry truth.

References: docs/reference-fixtures/M00-REVIEW.md, M03-REVIEW.md and frozen manifest. No new fixture bytes or approvals required for this operation on existing approved truth. Independent evidence is separate from application output. Selection failures, stale geometry, missing topology, clipping limits and layer capacity must preserve the current board/clipboard. Session clipboard contains immutable resolved artwork, usable within this app session. Paste retains physical placement and resolves material union against the target.

## Undo and redo

The session keeps up to 100 artwork transactions. Each completed artwork import batch, layer removal and geometry edit adds a step. **Delete all** asks for confirmation and shows the layer count. Hold Shift while clicking **Delete all**, or press Shift+Delete while it has focus, to skip the prompt. Undo restores removed layers in stack order along with the previous active layer and layer selection. Undoing a move restores its source and removes its destination in one step.

Use **Edit → Undo** (Ctrl/Command+Z) or **Redo** (Ctrl/Command+Shift+Z). New edits discard the redo branch. Clipboard contents and presentation changes such as names and colours survive replay. Opening a project or refreshing starts a new history.
