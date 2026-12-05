# Drag-and-drop import and aligned multi-Gerber layer model

16 October DXF follow-up: a single `.dxf` selected/dropped through the workspace, canvas or layers opens the cancellable simplification review rather than the Gerber importer. Review does not append a rejected layer or mutate existing artwork. Mixed DXF/other-file batches fail before any publication. The dialog also accepts one dropped DXF. Existing multiple-Gerber/SVG/ZIP and atomic project routes remain separate. Scope: [DXF_SIMPLIFICATION.md](DXF_SIMPLIFICATION.md).

**Status:** M04 implements aligned multi-file drop/picker paths, editable ordered layers, visibility/colour/opacity, physical measurement, grouped SVG and per-layer SVG/DXF. Workers report progress and terminate on cancellation. Authorised in-app browser and DOM handler evidence are recorded; ZIP remains unsupported until M07.

## Pick and place centroids

The **Pick and place** tool is available once artwork has loaded, including when its layers are hidden. If no centroid file is loaded, the dock offers **Import pick and place…** and **Supported formats and headers**. The help dialog lists required and optional columns, units and header aliases, with a CSV example.

Drop a centroid file on the canvas or Layers, or use **File → Import pick and place…**. CSV, TSV, XLSX, POS, MNT, MNB, PNP, CENTROID, XY and recognised TXT exports can share a drop with artwork. Text tables accept comma, tab, semicolon or whitespace separators and quoted fields. A cancellable Worker parses placement data. XLSX reads the first tab in workbook order, including cached cell values, and rejects duplicate workbook parts or worksheet cells.

Headers can appear after a preamble and can reorder columns. Designator aliases include `RefDes`, `Placement ID`, `Placement Identifier`, `Placement Designator` and `Placement Reference`. An explicit designator heading takes precedence when a placement ID column is also present. Position and rotation aliases include `Mid X`, `PosY` and `Rotation`. Headerless tables can use designator, X, Y, optional angle and side. The KiCad-style designator, value, package, X, Y, angle and side layout is also recognised. A file can contribute up to 5,000 points. The import status reports skipped invalid rows and rejected files.

Placement coordinates use millimetres in the viewer and saved projects. Units declared in a heading such as `X (µm)`, a preamble such as `Units: in`, or a coordinate suffix are applied to both axes. Microns can also be written as `um` or `μm`. Conflicting declarations appear in the import error report.

For unlabelled files, import compares the placement span and position with the combined bounds of Gerber layers already loaded or included in the same batch. It selects and applies **in**, **mil** or **µm** when the scale differs substantially and the converted positions fit. With insufficient evidence it selects **mm**. Gerbers added later can produce a suggestion in the dock. A declared unit can also produce a suggestion if the placement bounds point to a different scale. Use **Source units** to interpret the original coordinates before moving, rotating or mirroring the file.

If a placement file fails to load, **Pick and place import failed** lists the rejected files from the batch. **Copy details** copies the report for troubleshooting. Where available, the report includes text encoding, separator attempts, detected columns, worksheet or source line numbers, and up to eight examples of invalid rows per layout. A file with usable placements still loads, and the status reports how many invalid rows it skipped. Use **Import pick and place…** to diagnose a TXT file whose layout the shared drop target cannot identify.

The **Pick and place** dock opens after import. Each file can be shown, hidden, fitted or removed independently. Hover over an icon or focus it with the keyboard to see its tooltip. Point labels show designators. Hover over a centroid for coordinates, rotation and imported fields. **Show rotation arrows** uses +X for 0° and positive degrees turn anticlockwise.

Choose the **Both sides**, **Top** or **Bottom** icon under **Centroid side** to filter the overlay, snap points and pad searches using the imported side or layer column. **Both sides** includes rows without a recognised side. Alignment still transforms the whole file. **Designators only** centres the text on each centroid and hides its dot and rotation arrow. It starts off.

Use the **Designator browser** to filter the wrapped designator tags by name. The cross beside the filter clears the text and keeps your selection. Hover over a tag for a temporary highlight at the current zoom. Highlighted locations show the designator centred inside a ring sized to fit the text. By default, clicking a tag replaces the previous location. An exact, case-insensitive filter match selects automatically. For repeated designators the filter selects the first eligible occurrence in file order, and numbered tags let you locate each occurrence separately. Enable **Select multiple designators** to tick several designators and locate every eligible occurrence of each. **Flash selected** repeats the highlight. **Auto-zoom to selection** centres the selected locations at half the tight-fit scale and keeps at least 20 mm visible on the shorter viewport axis. It starts off. Reduced-motion mode uses a steady ring.

When a filter matches multiple placements, use **Select all** beside the filter to replace the current selection with every matching placement in the chosen file and on the current side.

**Filter designators** starts at two lines and can be resized vertically. Enter or paste designators separated by newlines, spaces, tabs, commas or semicolons to locate the whole group. Every designator must match the chosen file and side before the list automatically changes the current selection or auto-zoom. The browser lists any missing designators.

**Show radius** draws a circle around each selected placement in both the ordinary view and Map mode. It starts enabled, with a radius of 0.5 mm. Set **Radius (mm)** and click **Select overlapping pads** to select resolved artwork that touches or overlaps those circles in the current **Select mode**. The button also works with the preview hidden. A circle wholly inside a hole makes no hit. Each placement with two or more hits forms a group. The bottom status bar shows the selected designators, distinct artwork objects, groups, pairs and unique group shapes. Shape comparison uses Matching's tolerance and checks both pad boundaries and relative positions under rotation and translation. If the search cannot verify the count within its limits, it reports that the count is unavailable. Placements claiming the same artwork object trigger a warning in the Designator browser. **Clear object selection** (Ctrl+D) deselects the artwork and keeps the selected designators.

**Map mode** hides the usual centroid display and uses leader arrows to connect designators to their exact positions. Labels can go above, below, left or right of the board bounds. Hover recolours a selected callout in place and previews unselected designators where there is room. **Flash selected** briefly brightens the selected arrowheads, lines and labels in place. With reduced motion enabled, the callouts stay steady. **Fit map** and auto-zoom reserve space around the board. A map with more selected callouts than available positions reports the overflow.

**Leader layout** applies to the preview and both map exports. **Route around obstacles** can move the single elbow to clear pads and other leaders. **Straight leaders** is the default and uses a direct shaft with a short horizontal or vertical landing at the label. The tab remembers your choice across reloads.

The map uses the visible artwork bounds and fills nearby slots on all four sides before using rows farther from the board. It favours routes that cross less artwork and avoid other leaders and labels, then favours shorter routes. For groups of up to 64 callouts on artwork, labels can slide along a margin to line up with their pads, or exchange positions to reduce crossings. Densely packed areas may still have crossings. The preview, SVG and PDF use the same routing.

In **Map mode**, select the designators to keep and use **Export → Export map SVG** or **Export → Export map PDF**. Both formats use black outlines on white, including outlined artwork interiors, holes and arrowheads. The vector exports include the visible board layers, leader lines and selectable designator text. SVG grows to include all callouts. PDF fits the board on landscape A4 and repeats it on additional sheets when needed. Hover previews are temporary.

Map and artwork PDF exports share **Outline width (mm)**. It defaults to **0.025 mm** on paper and stays the same when the artwork is fitted to the page. Change it in the PDF export dialog. Map leaders and arrowheads use a slightly heavier stroke so they remain distinct from the artwork.

In **Export map PDF**, **Arrowhead size (%)** defaults to 33% of the original size. Choose **No arrowheads** under **Leader ends** to draw bare lines ending at the exact centroids. The dialog remembers both settings.

- **Move by centroid** uses the picked centroid as the base for translating the whole file. Pick a destination, or enter absolute or relative coordinates in the command line.
- **Rotate about point** uses the entered angle and a picked or typed pivot. **Mirror by line** uses two picked or typed axis points. The flip buttons use the centre of the file's bounds.
- During destination, pivot and axis prompts, right-click or open **Point options** from the command line to use the same snaps and point modifiers as artwork tools. Other visible files can supply Node snaps.

Centroid files, headings, visibility and alignment save with the project. Artwork exports contain resolved artwork only.

## User-visible behaviour

- A prominently labelled drag-and-drop target accepts **multiple Gerber files dropped in one action**; support repeated drops to append layers to an existing document.
- An accessible **Choose files** input (`multiple`) provides the same processing path for keyboard and non-drag users; do not depend solely on drag/drop.
- Provide hover/drag-active affordance, per-file loading/progress/error indicators and a drop summary (imported, rejected, duplicate, unsupported).
- Each accepted Gerber file is shown as **one separate selectable layer** with filename, type/name, visibility, colour, opacity, ordering and warning status. Do not overwrite layers when filenames match.
- Open a layer's context menu and choose **Select all objects** to select its resolved artwork. If artwork is already selected, **Add all objects to selection** keeps those objects and includes the clicked layer's artwork. The action applies to the clicked layer in either **Select mode** and is available for visible, non-empty layers with non-zero opacity.
- Document bounds fit the union of all included layers. Support viewing a single layer or all layers, and persistent visibility toggles during a session.
- Preserve original file contents and source metadata in memory only until the session/user removes them; do not upload by default.
- A dropped ZIP should be recognised as an archive, not parsed as Gerber. Secure archive handling is mandatory for M07; M01 may show an explicit 'ZIP import not yet available' message rather than silently ignoring it.
- File type detection must inspect content and use extensions only as heuristics; do not blindly accept arbitrary text or claim all CAM formats are Gerber.

## Multi-file document and alignment

- One `BoardDocument` contains an ordered collection of `BoardLayer` records, each with stable unique ID, original name, optional Gerber file attributes, source units, source diagnostics, visible/opacity/colour state and its own canonical geometry.
- Each Gerber is parsed **independently**, including separate format/units/modal state. No state leaks between files. No interleaving of instructions from different sources.
- Convert each file's model coordinates into millimetres using its own format and units, then render/export in a **shared absolute board-coordinate frame**. Never automatically translate layers so their individual bounding boxes share a minimum origin, nor resize them to fit each other.
- Reordering layers changes visual stacking **only**. It must not change individual shapes, units, source coordinates or per-layer physical bounds.
- Gerber clear/dark polarity resolves *within each Gerber layer*. Do not subtract a clear area in one layer from copper artwork in another. Overall multi-layer preview visually composites independent resolved layers.
- Use X2 metadata for layer name/type if present; use filename patterns as a fallback and allow explicit user correction. Avoid inferring a guaranteed stack-up/order from incomplete filenames.
- Treat `.GTL`, `.GBL`, `.GTS`, `.GBS`, `.GTO`, `.GBO`, `.GKO`, `.GM1`, `.GBR` and similarly common Gerber extensions as candidates, not guarantees. Excellon `.DRL` and unrelated files must be flagged separately until formally supported.
- Duplicate filenames (including repeated drops) retain independent IDs and can be renamed/replaced/removed deliberately; exact duplicate content may be detected via hash but must not be silently discarded.
- The output modes should include SVG single grouped file vs per-layer SVG; DXF one drawing with separate CAD layers vs per-layer DXF. M01 can support a deliberately limited subset; complete options are gated in M04/M05/M07.

## Web import adapter boundary

`apps/web` is responsible for `DragEvent` / `DataTransfer`, `FileList`, browser `File`/`Blob` decoding and worker dispatch. `packages/gerber-parser` **must never import DOM/File APIs** and must accept plain `string` or `Uint8Array`. ZIP extraction also remains an import-layer concern; it supplies independent byte buffers to the parser for each extracted file.

Avoid parsing on the main thread for large inputs. Set max-file count, max compressed/uncompressed size and expansion ratio and fail recoverably with per-file error output. Sanitize ZIP entry paths and display names. No filesystem writes are required in browser mode.

## Staged implementation

**M00:** document `BoardDocument`, `BoardLayer` and import adapter interfaces; draft aligned mixed-unit multi-file fixture (`A001`) and source provenance.

**M01 (mandatory):** add HTML file input with `multiple`, drag-and-drop handling for at least two Gerber sources, parse each independently, create two aligned layers, list layers, toggle visibility, choose distinct colours and preview shared bounds. Preserve per-file diagnostics. Basic SVG/DXF can export the currently selected layer only if combined output is not ready, but UI must clearly state that limitation.

**M04:** complete accessibility, keyboard fallback, drag-active feedback, repeated-drop append, remove/rename/reorder, opacity controls, combined SVG grouping, fit-to-all and per-layer measurements, worker progress/cancellation.

**M05:** preserve imported layer distinctions in DXF tables/entities; verify separate DXF layers align and individual-layer exports do not get shifted.

**M07:** add safe ZIP drops/extraction, batch and combined exports, layer classification/override, duplicate filename policies, invalid archive diagnostics and resource protection.

## Independent alignment reference cases and testing

- **A001:** two approved source Gerbers (`F005` mm rectangle and `F006` inch circle) share physical centre **(25.4 mm, 12.7 mm)**. The rectangle has area 24 mm² and bounds `(22.4,10.7)-(28.4,14.7)`; the circle has radius 2.54 mm, area `π × 2.54²` mm² and bounds `(22.86,10.16)-(27.94,15.24)`. Combined viewport bounds = `(22.4,10.16)-(28.4,15.24)`. The document has **two independently resolved layers**, not one merged or subtracted artwork region.
- Approve source syntax and displayed alignment using an unrelated Gerber viewer and record tool versions, reviewer and hashes before using A001 as release-blocking truth. A001 was independently approved by Andy on 2026-10-11; source/reference hashes are frozen in the manifest.
- Drag two files simultaneously; assert two unique IDs, separate names and parse results, same world-origin, correct bounds and centre.
- Drop a third file later; ensure existing layers and visibility state persist, no parser state leaks, and ordering is deterministic.
- Import exact duplicate name/data; assert neither layer is silently discarded; explicit replace/remove works.
- Toggle/reorder layers; assert source physical coordinate data is unchanged.
- Use an inch input and mm input with shared fiducial; measure aligned positions after unit conversion, SVG output and DXF output.
- One valid + one malformed Gerber; report per-file failures, preserve the valid layer, and prevent silently exporting the malformed file as if successful.
- Playwright `setInputFiles` and simulated drag-and-drop must exercise the **same** import pathway. Cover keyboard access, hover state and multiple input handling.
- ZIP tests in M07 include path traversal, nested folders, duplicate entry names, oversized decompression and malformed contents. Accepted sources within ZIP become distinct layers just like ordinary drops.

M02 local processing limits: 1 MB per source, 20,000 commands and 1,000 exposures per layer; excess input returns errors. Coordinates are decoded from bounded integers, scaled once to mm using IEEE-754 numbers without quantisation, and checked against 1e-10 mm fixture comparisons. M03 uses a 1 nm integer clipping grid and bounded curve tessellation. M04 dispatches each file to a dedicated Worker and discards cancelled batches while preserving existing layers. The UI bounds batches to available row capacity; rejected inputs consume rows. Layer rows, including rejected inputs, count towards the current 32-layer session limit.

M07 archive policy: bounded ZIP32 stored/DEFLATE, UTF-8/ASCII safe names, full local/central record validation and CRC; no ZIP64/encryption/symlinks/nested ZIP. Limits: 8 MB compressed or expanded batch, 1 MB entry, 128 entries/archive, 100:1 declared ratio, 32 retained rows. Paths are provenance only. Exact duplicate paths/basenames are retained; display names may be overridden. `.FileFunction` overrides extension heuristics; manual type changes retain source attributes. Archive/import/export Workers terminate on cancellation. Exports include indexed ASCII filenames and report.json with settings and per-source selected/hidden/rejected status/diagnostics; 8 MB/export entry and 32 MB aggregate. Grouped layers retain separate colours, names and absolute geometry.

## SVG layer input — 14 October 2026

The same multiple picker/drop route now admits filled SVG artwork through a bounded vector Worker. SVG physical dimensions and viewport origin define its world-mm frame (Y-up); no per-layer origin fitting occurs. SVG source/XML is historical input, with sourceFormat and no Gerber syntax/provenance. Projects preserve both geometry and XML. Supported input and explicit conversion requirements: docs/VECTOR_INTERCHANGE.md. Gerber alignment and independent state remain unchanged.
