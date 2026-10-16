# Aperture library

Open the **Library** tool tab for the full-window manager. Browse shapes on the left, inspect their physical preview in the centre and edit details on the right. **Return to artwork** restores the previous tool; reopening retains search, selection and list position. The library belongs to this browser profile and site origin, independently of the open project. No library data is uploaded or stored in the application bundle. Export backups regularly; clearing browser site data can remove the working library.

## Create and find shapes

- **Import shape…** accepts supported Gerber, DXF and SVG artwork using the same readers as replacement import. Gerber/SVG physical dimensions are authoritative. DXF opens a focused units/layers/entity/interpretation review beside an automatic material preview. Missing units must be chosen explicitly; changing a setting hides stale material until its replacement is ready. **Confirm shape import** uses the exact geometry reviewed, even when header units are present. Unsupported geometry fails explicitly.
- **Save selection…** captures complete current material items, including holes and disconnected pieces. **New numerical shape** creates a circle, rectangle, obround or regular polygon in millimetres.
- Set a name, notes and comma-separated tags, then **Save shape**. Pick the placement anchor in the preview (snaps to centres and analytic boundary features), use **Bounds centre** / **Source origin**, or enter its X/Y coordinates. The preview supports wheel/button zoom, middle-button drag pan, **Fit shape and anchor**, axes and keyboard F/plus/minus/arrows while focused. Imported shapes default to their bounds centre; choose `(0,0)` explicitly when an imported aperture's original origin is the desired anchor.
- Search matches every typed word across names, notes and tags, in any order and without case sensitivity. Filter by tag and sort by name, physical width/height or newest revision. Only 50 rows render per page; one selected preview avoids generating a canvas for every entry. Saved shapes are selected and revealed even if the previous filters would hide them.
- **Edit details** creates a revision, retaining earlier revisions for pinned rules. **Duplicate** makes an independent entry. Referenced shapes cannot be deleted until their rules are removed. Numerical creation currently saves canonical geometry, rather than a retained parametric editor.

## Replace artwork

Choose a library entry and **Use for replacement**. For selected artwork, choose one whole pattern or each item at the same orientation, start replacement, review alignment/occurrences, **Preview replacement**, then **Apply replacement**. Saved anchors preload automatically. Existing warning acknowledgement and undo/redo apply.

Open the **Rules** tab to search and filter saved geometry or D-code rules. To reuse a geometry match, select source artwork, choose its replacement library entry and expand **Save source matching rule**. Set tolerance, **Save matching rule**, enter rule name/notes in the inline editor and **Save rule**. Later, **Find source matches** opens Replace; **Find saved source** searches the active layer. Review incomplete/uncertain results, included sets and explicit orientation for ambiguous patterns before preview/apply. Matching permits rigid translation/rotation, without automatic reflection or scaling.

For **Replace by D-code**, select a library replacement, expand that section and choose the current layer's D-code/definition revision. Review flash occurrences; source aperture mirror, rotation, scale and repeat/image placement are inherited about the library anchor. Preview and apply. **Save D-code rule** stores the definition fingerprint against the exact replacement revision, with an inline name/notes form. Reuse requires explicit target layer/definition review; D-code numbers alone are never global identities.

D-code replacement replays the original ordered exposures, preserving overlaps and clear/dark order. Multiple source overrides, enabling/disabling operations, adjustment and undo are supported. D01 sweeps and aperture-block substitution are excluded; mixed-use tools require an explicit flashes-only choice. Negative images, zero-exposure flashes, old missing placement provenance and incompatible material edits require reimport or geometry matching. D-code adjustment is unavailable after dependent material edits; do not expect source replay to discard those edits. Standard definition fingerprints can rebind across files; macro dependencies remain source-bound conservatively.

## Backup, restore and projects

Open the **Backup** tab; export status remains visible beside the view tabs. **Export library** downloads `.gsaplib`; **Export selected shape** includes its historical revisions and dependent rules. An export status means the download started, not that the browser proved the file was retained on disk.

**Import library…** validates the archive before showing its summary. Keep existing conflicts by default, import as copies, or deliberately replace conflicts using the confirmation checkbox. **Confirm library import** publishes everything atomically. Failure/cancellation retains current data. Compatible optional extensions survive export/resave. Format, limits and machine-readable schema: [APERTURE_LIBRARY_FORMAT.md](APERTURE_LIBRARY_FORMAT.md).

Idle library views refresh when another tab or tool saves. Active drafts remain available and require a reload before saving conflicting changes. Storage/quota errors are visible and do not report success.

Project files carry their own exact replacement geometry, settings and replay baseline. Reopening or adjusting a project works without access to the library. Editing/deleting a library entry does not alter an existing project. Ordinary artwork exports continue to use the same canonical material as preview; original Gerber command/aperture preservation is not promised.

## Drafts and navigation

Save/Cancel remain in the bottom bar while editing shape details. Changing to another shape, importing, creating or reloading asks before discarding unsaved work; **Keep editing** retains the draft. Switching view tabs or **Return to artwork** keeps drafts available in this session. Closing/reloading the page warns about unsaved drafts; drafts are not durable storage. Incompatible concurrent library changes still require an explicit reload before saving.
