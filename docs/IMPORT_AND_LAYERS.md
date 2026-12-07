# Drag-and-drop import and aligned multi-Gerber layer model

Import Gerber, SVG and supported ZIP archives through the file picker or by dropping files into the workspace. Each accepted artwork source becomes an editable layer in shared board coordinates. Gerber Studio's grouped SVGs restore their individual exported layers.

When Gerber interpretation skips an unimplemented command, the layer retains a source-located warning and the preview is provisional. Gerber export reports the provisional artwork, and registration or netlist checks report affected results as inconclusive. Replacement sources require complete interpretation.

Separate drawings carry their declared layer functions. When a manufacturing layer contains objects declared `.AperFunction,NonMaterial`, including inside flashed aperture blocks, Gerber Studio reports the source location and preserves the image. Exports flag the mixed artwork, and affected registration and netlist results are inconclusive.

Complete-set registration compares `.AperFunction,Profile` replicas with the separate profile in their shared declared coordinate frame. Drawn profiles use the tool centreline, and filled regions contribute their physical boundaries. Mixed profiles combine both, including cutouts defined by a retraced cut-in. The comparison ignores segmentation and traversal direction. Missing or invalid reference paths and ambiguous tolerance cases produce inconclusive findings.

Registration checks that declared plated castellated bores cross an outer or cutout edge of a separate profile in the same declared frame. Netlist verification clips copper to that profile, subtracts the castellation bores through their declared spans and checks each retained plated arc independently. Splitting a straight edge or circular cutout into equivalent pieces preserves the result. A transverse crossing exactly at a corner can also be checked. Rounded profiles, tangencies and marginal contacts can leave the result inconclusive.

Registration also checks paste components against a single matching declared pad in the shared coordinate frame. Overhangs beyond a CuDef copper footprint or an SMDef mask opening produce advisories. Shared apertures, missing mask evidence and contacts within tolerance produce inconclusive findings. Pads may have no paste component.

If a later clear can reach a declared pad, mask, legend and paste checks use the copper that survives inside its original flash boundary. Copper restored by later dark objects contributes to physical coverage. The check makes no inference about which pin owns that restored material.

Component pin registration checks whether a later clear affects the attributed copper at the marker. A clear that removes that copper or puts the marker within the boundary tolerance leaves the association inconclusive unless a later flash carries the same pin reference.

Netlist verification uses the pin and net of each placed aperture-block member, including nested transformations and clear siblings. Conflicting labels, named nets without a verifiable pin and repeated placement of the same block terminal remain inconclusive. Older project snapshots with attributed blocks may need the original source reimported to recover the member placements.

A single `.dxf` selected or dropped into the workspace opens the cancellable simplification review. The review leaves existing artwork intact until import is confirmed. Mixed DXF and other-file batches fail before any layers are added. The review dialog also accepts one dropped DXF. See [Import and simplify DXF](DXF_SIMPLIFICATION.md).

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
- For Gerber and SVG imports, **Load time** in Layer Properties measures elapsed time from requesting the import to preparing the layer. Hover or focus the value to see the timing waterfall. Batch preparation includes any ZIP extraction and is shared by files in the batch. Gerber timings include separate stages for starting the worker, sending the source, processing it and receiving the result. SVG processing includes reading the XML structure, converting it to artwork and exchanging messages with the worker. The interval ends before the batch joins the board and the preview is drawn. Project saves omit these session measurements.
- Open a layer's context menu and choose **Select all objects** to select its resolved artwork. If artwork is already selected, **Add all objects to selection** keeps those objects and includes the clicked layer's artwork. The action applies to the clicked layer in either **Select mode** and is available for visible, non-empty layers with non-zero opacity.
- Document bounds fit the union of all included layers. Support viewing a single layer or all layers, and persistent visibility toggles during a session.
- Preserve original file contents and source metadata in memory only until the session/user removes them; do not upload by default.
- The importer extracts supported ZIP members and processes each artwork source separately. Invalid or unsupported archives produce an import diagnostic.
- File type detection must inspect content and use extensions only as heuristics; do not blindly accept arbitrary text or claim all CAM formats are Gerber.

## Multi-file document and alignment

The layer diagnostics dialog checks individual files, a complete fabrication set or an assembly set. Assembly mode accepts omitted inner copper while checking the supplied component and drill references against the physical stack. Full electrical verification uses fabrication mode. Zero-width stencil paths stay out of the base artwork and appear on request under **View → Stencil guides**.

- One `BoardDocument` contains an ordered collection of `BoardLayer` records, each with stable unique ID, original name, optional Gerber file attributes, source units, source diagnostics, visible/opacity/colour state and its own canonical geometry.
- Each Gerber is parsed **independently**, including separate format/units/modal state. No state leaks between files. No interleaving of instructions from different sources.
- Convert each file's model coordinates into millimetres using its own format and units, then render/export in a **shared absolute board-coordinate frame**. Never automatically translate layers so their individual bounding boxes share a minimum origin, nor resize them to fit each other.
- Reordering layers changes visual stacking **only**. It must not change individual shapes, units, source coordinates or per-layer physical bounds.
- Gerber clear/dark polarity resolves *within each Gerber layer*. Do not subtract a clear area in one layer from copper artwork in another. Overall multi-layer preview visually composites independent resolved layers.
- Use X2 metadata for layer name/type if present; use filename patterns as a fallback and allow explicit user correction. Avoid inferring a guaranteed stack-up/order from incomplete filenames.
- Treat `.GTL`, `.GBL`, `.GTS`, `.GBS`, `.GTO`, `.GBO`, `.GKO`, `.GM1`, `.GBR` and similarly common Gerber extensions as candidates, not guarantees. Excellon drill import recognises an `M48` header by content, including in `.drl` files.
- Duplicate filenames (including repeated drops) retain independent IDs and can be renamed/replaced/removed deliberately; exact duplicate content may be detected via hash but must not be silently discarded.
- SVG and DXF can export layers together or as separate files. Combined SVG groups and DXF layers retain the artwork's shared board coordinates. See [Vector interchange](VECTOR_INTERCHANGE.md) for format limits.

## Web import adapter boundary

`apps/web` is responsible for `DragEvent` / `DataTransfer`, `FileList`, browser `File`/`Blob` decoding and worker dispatch. `packages/gerber-parser` **must never import DOM/File APIs** and must accept plain `string` or `Uint8Array`. ZIP extraction also remains an import-layer concern; it supplies independent byte buffers to the parser for each extracted file.

Avoid parsing on the main thread for large inputs. Set max-file count, max compressed/uncompressed size and expansion ratio and fail recoverably with per-file error output. Sanitize ZIP entry paths and display names. No filesystem writes are required in browser mode.

## Independent alignment reference cases and testing

- **A001:** two approved source Gerbers (`F005` mm rectangle and `F006` inch circle) share physical centre **(25.4 mm, 12.7 mm)**. The rectangle has area 24 mm² and bounds `(22.4,10.7)-(28.4,14.7)`; the circle has radius 2.54 mm, area `π × 2.54²` mm² and bounds `(22.86,10.16)-(27.94,15.24)`. Combined viewport bounds = `(22.4,10.16)-(28.4,15.24)`. The document has **two independently resolved layers**, not one merged or subtracted artwork region.
- Approve source syntax and displayed alignment using an unrelated Gerber viewer and record tool versions, reviewer and hashes before using A001 as release-blocking truth. A001 was independently approved by Andy on 2026-10-11; source/reference hashes are frozen in the manifest.
- Drag two files simultaneously; assert two unique IDs, separate names and parse results, same world-origin, correct bounds and centre.
- Drop a third file later; ensure existing layers and visibility state persist, no parser state leaks, and ordering is deterministic.
- Import exact duplicate name/data; assert neither layer is silently discarded; explicit replace/remove works.
- Toggle/reorder layers; assert source physical coordinate data is unchanged.
- Use an inch input and mm input with shared fiducial; measure aligned positions after unit conversion, SVG output and DXF output.
- One valid + one malformed Gerber; report per-file failures, preserve the valid layer, and prevent silently exporting the malformed file as if successful.
- File picker and simulated drop tests exercise the same import pathway. Cover keyboard access, drag feedback and multiple input handling.
- ZIP tests cover path traversal, nested folders, duplicate entry names, oversized decompression and malformed contents. Accepted sources within a ZIP become distinct layers just like ordinary drops.

## Resource limits and archive handling

The [Gerber configuration](GERBER_CONFIGURATION.md) lists the current file, command, exposure, archive and layer limits. Rejected layers count towards the workspace layer limit. Artwork import uses Workers and discards cancelled batches while preserving existing layers.

ZIP import accepts stored and DEFLATE entries in ZIP32 archives with safe UTF-8 or ASCII names. It validates local and central records and CRCs, and rejects ZIP64, encrypted entries, symlinks and nested archives. Paths are retained as provenance. Exact duplicate paths and basenames are retained, and display names can be changed. `.FileFunction` overrides extension heuristics, and manual type changes retain source attributes.

Gerber and SVG contents are validated as UTF-8 when importing loose files and expanded ZIP entries. A malformed byte sequence produces a per-file diagnostic, so valid siblings can still be loaded.

Archive import and export Workers terminate on cancellation. ZIP exports use indexed ASCII filenames and include `report.json` with settings, per-source status and diagnostics. Import recognises this report when its output names match files in the archive and excludes it from the artwork queue. Export ZIPs have separate limits of 8 MB per entry and 32 MB in total. Grouped layers retain separate colours, names and absolute geometry.

## SVG layer input — 14 October 2026

The picker and drop routes use the same SVG Worker as aperture libraries and pattern replacement. External SVG uses a physical viewport datum with Y-up board coordinates. Gerber Studio exports carry the original board datum. Projects preserve the original SVG text and the resolved geometry. [SVG artwork features and limits](VECTOR_INTERCHANGE.md#svg-artwork).

## Excellon drill input

Open or drop the drill file to add an **NC drill** layer. Bores render as discs at their original board coordinates, with diameters from the tool table. Projects preserve the original drill text and resolved geometry. The import supports absolute round hits, omitted axes and relative `R` repeats. Routed paths, slots, incremental coordinate mode and plating classification are outside this import. An unsupported geometry command rejects the layer with its source line.

Decimal coordinates carry their own precision. Fixed-point coordinates require an explicit format, except for full-width seven-digit inch coordinates with an Allegro tool report. That case uses 2:5 and reports the assumption in layer diagnostics. The BeagleBone Black sample uses this layout, confirmed by its NC settings.
