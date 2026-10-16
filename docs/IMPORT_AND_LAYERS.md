# Drag-and-drop import and aligned multi-Gerber layer model

16 October DXF follow-up: a single `.dxf` selected/dropped through the workspace, canvas or layers opens the cancellable simplification review rather than the Gerber importer. Review does not append a rejected layer or mutate existing artwork. Mixed DXF/other-file batches fail before any publication. The dialog also accepts one dropped DXF. Existing multiple-Gerber/SVG/ZIP and atomic project routes remain separate. Scope: [DXF_SIMPLIFICATION.md](DXF_SIMPLIFICATION.md).

**Status:** M04 implements aligned multi-file drop/picker paths, editable ordered layers, visibility/colour/opacity, physical measurement, grouped SVG and per-layer SVG/DXF. Workers report progress and terminate on cancellation. Authorised in-app browser and DOM handler evidence are recorded; ZIP remains unsupported until M07.

## User-visible behaviour

- A prominently labelled drag-and-drop target accepts **multiple Gerber files dropped in one action**; support repeated drops to append layers to an existing document.
- An accessible **Choose files** input (`multiple`) provides the same processing path for keyboard and non-drag users; do not depend solely on drag/drop.
- Provide hover/drag-active affordance, per-file loading/progress/error indicators and a drop summary (imported, rejected, duplicate, unsupported).
- Each accepted Gerber file is shown as **one separate selectable layer** with filename, type/name, visibility, colour, opacity, ordering and warning status. Do not overwrite layers when filenames match.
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
