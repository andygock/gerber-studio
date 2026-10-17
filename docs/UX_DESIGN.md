# UX design notes: minimise user friction

Project guidance for Gerber Studio, recorded 17 October 2026 from the stencil workflow redesign. Read alongside [agent rules](../AGENTS.md) and [styling requirements](STYLING.md). These are design principles, not a requirement to preserve the current layout.

## Design the task, not the inherited interface

Start with what the person needs to accomplish. Keep an existing control, panel or interaction only when it helps that task. Existing code, compatibility with an old screen and implementation convenience are not reasons to retain poor UX.

For stencil editing, the normal route is:

**Select pads → choose an operation or preset → edit parameters → inspect the live result → Apply.**

Specialist work should have a clear destination without making this route longer. Keep historical project compatibility in the data/replay layer; it does not require a duplicate legacy editor on screen.

## Make the next action obvious

- Let users start from the object they are working on: selecting a pad should lead directly to modifying it.
- Carry the selection into the operation instead of asking users to select or identify the same objects again.
- Keep the affected layer, target scope and target count visible.
- Show the parameters relevant to the chosen operation. Switching from resizing to windows should replace the parameter set, rather than append another form.
- Use meaningful names and counts in operation lists. Keep UUIDs and internal keys out of routine labels.
- Make saved operations editable where they belong, beneath their owning layer. Avoid another duplicate operation list elsewhere.

A short workflow still needs to be understandable. Do not replace a clear label with an unexplained icon just to save a click or a few pixels.

## Organise by purpose, not by accordion

Use a small number of explicit task destinations. Editing, target review, presets and batch rules are different activities. Process profiles, orientation, copper references and notes can have their own settings destinations.

Routine controls should be visible when their destination is selected. Do not make someone open the correct view and then expand another section to reach its main controls.

Use disclosure only when the hidden material is lengthy, optional and unnecessary for the normal decision: raw parameter snapshots, provenance or diagnostic thresholds are reasonable examples. Important findings, required inputs and primary actions are not.

Do not expand every old accordion and call that a redesign. Remove duplication and reorganise the information first. Hidden inactive tab content may preserve drafts internally; that is different from making users hunt through collapsed controls.

## Keep actions reachable without starving the editor

Keep Apply, cancellation/discard, preview status and preview display controls outside the scrolling parameter form. The form and result rows should scroll independently.

A fixed footer is useful only if it leaves enough room to work. Measure the complete workspace, including application headers, tool navigation, command areas and status bars. A footer full of long buttons can be as obstructive as an action buried at the bottom of a form.

Use concise visible labels such as **Preview**, **Apply**, **Discard**, **Original**, **Changes**, **Result** and **Fit targets**. Preserve precise accessible names where needed. Avoid repeating the tool name on every button.

Pair related numerical fields where comparison helps: rows/columns, horizontal/vertical web and X/Y margins. Keep units visible and consistent. Avoid duplicated inputs for the same value in different sections.

## Reduce pointing effort and misclicks

- Give ordinary desktop control rows approximately 30–32 px of usable height; treat this as a project starting point, not proof of usability.
- Make the whole checkbox label clickable. Avoid tiny triangles as the only useful target.
- Keep actions in stable positions while values, warnings and previews change.
- Provide clear hover, focus, selected, disabled and busy states without changing layout dimensions.
- Preserve keyboard operation and visible focus. Hover must never be the only way to discover or inspect something.
- Use short, concrete labels. Explain a restriction next to the affected control rather than in a distant help paragraph.

## Preview while the user works

Use a short debounce for live preview so typing does not launch a job for every keystroke. Cancel superseded work and prevent late results from appearing as current.

Offer an explicit manual mode for expensive work. Cancellation must actually stop computation; it should not immediately restart the same job. Keep the previous camera position unless the user asks to fit or navigate to a target.

Separate kinds of change:

| Change | Expected response |
| --- | --- |
| Physical parameters or target set | Recompute geometry and relevant checks |
| Process profile or foil thickness | Reanalyse the matching cached geometry |
| Name or manufacturing notes | Update metadata without discarding valid geometry |
| Owning geometry changes | Invalidate the preview and prevent stale application |

Do not make the user repeatedly calculate unchanged geometry or re-enter settings because the UI switched views.

## Review results beside the work

Use a resizable dock for findings and batch assignments. Clicking a row should highlight or fit its target while leaving the table, filters and review context open.

Keep a full-window report available when someone needs more space. Returning to the dock should preserve the same review. A modal must render outside hidden tool views; switching presentation must not make it invisible or trap input.

Give tables enough column width to remain readable. Horizontal scrolling is preferable to squeezing every value into a narrow column with excessive wrapping. Keep export controls compact and separate from the scrolling rows.

Show useful status directly: **Checks finished · 24 findings · 3 unavailable** conveys more than a generic success message. Explain unavailable checks. Distinguish expected segmentation from unexpected merging, hole loss or ambiguous ownership; never hide uncertainty to make the workflow look cleaner.

## Make reuse fast

Load saved recipes automatically. Provide search, recognisable previews, favourites and recent use. Selecting a recipe should copy its immutable settings and return users to editing.

Keep quick saving straightforward. Put revision history, extended metadata, backup and deletion in an explicit management area. Do not place the entire library administration form between parameter editing and Apply.

A preset is a starting point, not approval of target selection, orientation or manufacturing suitability.

## Preserve context and protect the result

Retain drafts per layer/tool when users move around. Preserve meaningful filters and scroll positions where practical. Do not replay an old entry request over a newer draft when someone returns to a layer.

Preserve inputs, not invalid authority: a retained draft must not retain permission to apply a stale preview. Bind target IDs, copper references and results to their actual immutable owners.

When source flashes overlap, show explicit candidates with highlighting instead of guessing which source object owns the resolved material. Make accepted batch targets and exclusions visible, and retain exclusions when refreshing a saved batch.

Avoid routine confirmation prompts for reversible local edits. Use undoable operations and clear feedback. Require explicit decisions where ambiguity or a consequential action actually needs one.

## Review a change using the real workspace

Gerber Studio is desktop-only, with a minimum workspace of **1200 × 640 CSS pixels**. Preserve that workspace through overflow below the minimum; do not introduce a mobile layout.

For a meaningful interaction review, ask:

- Can someone reach Apply without scrolling through settings or losing the preview?
- Is there still enough visible parameter space after every fixed header/footer is counted?
- Are important fields and findings visible without opening routine disclosures?
- Does selecting a row preserve the table and the camera context needed for comparison?
- Do typing, cancellation, layer switching and late Worker results behave predictably?
- Can the workflow be completed with a keyboard, with focus visible throughout?
- Does the interface clearly identify its scope, units, warnings and unavailable checks?
- Have duplicate controls, redundant headings and implementation details been removed?

Measure the rendered layout, not just the CSS. In the stencil redesign, the first fixed-footer draft left about 31 px for parameters; compacting actions and removing redundant structure recovered about 190 px at the minimum workspace. This illustrates the need to inspect the whole composition, not a universal size target.

Choose verification proportionate to the change and follow the repository's testing/browser policy. Documentation-only changes do not require application tests or browser runs. For interaction changes that need visual verification, record the actual workflow and viewport checked, and distinguish observations from assumptions.

## Final decision rule

Every element should help users understand, choose, act, compare or recover. If it adds another click, another place to search or another value to remember, identify the benefit. If the benefit is weak, simplify or remove it.
