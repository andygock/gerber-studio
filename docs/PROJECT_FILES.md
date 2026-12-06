# Local project files

DXF replacement recipes may include `dxfSettings` (nested/openings interpretation, entity types and optional expanded-source indices). These require `dxf-boundary-selection-v1`; absent settings retain historical strict nesting. Canonical material remains self-contained and authoritative.

DXF replacements that use a recognised drawing unit other than millimetres or inches record `units: "header"` and require `dxf-header-units-v1`. Adjustment reuses the stored DXF header and source coordinates.

Gerber Studio saves a self-contained `.gerberstudio` file: a ZIP32 archive with DEFLATE compression, a versioned JSON manifest and SHA-256-addressed assets. Processing is local in a terminable Worker; projects are never uploaded. Save downloads a file using the project name; Save As chooses another name. Browser download preferences control the destination and whether an existing file is overwritten.

## Commands

File → New project, Open project…, Save project and Save project as…. Ctrl/Command+O opens the project picker; Ctrl/Command+S saves; Shift+Ctrl/Command+S saves under another name. Import Gerber files… continues to append independently aligned Gerber/ZIP inputs. Drop one project file onto the preview or Layers panel to replace the session. Mixed project/Gerber drops are rejected without modifying the session.

An asterisk beside the filename indicates unsaved project data. New/Open asks before discarding unsaved changes; closing/reloading the tab invokes the browser's unsaved-work warning. Invalid projects are validated before a replacement prompt, and failure/cancellation retains the current project. Undo/redo and the artwork clipboard start empty after opening.

## Version 1 contract

Precision drawing additionally preserves immutable shape definitions and a separate hashed drawing baseline. Projects require `editable-drawings-v1`, plus `rectangular-arrays-v1` or `polar-arrays-v1` when used. Those capabilities prevent older applications from silently dropping editable settings. Adjustments explicitly replay shapes; opening retains saved canonical material. [Drawing guide](DRAWING.md) describes editing, array and baking rules.

```text
project.json                  Format, required features, layers, settings, camera/pins
sources/<sha256>.gbr           Original UTF-8 Gerber text
sources/<sha256>.bin           Original byte source, when supplied as bytes
sources/<sha256>.dxf           Replacement source text shared between recipes
geometry/<sha256>.json         Canonical artwork and physical replacement operands
recipes/<sha256>.json          Editable replacement settings, with a DXF source reference
```

Manifest identity is `gerber-studio-project`, version `1`, world units `mm`, axis `Y-up`. Required capabilities are `canonical-geometry-v1` and `replacement-recipes-v1`. File version is independent of application version. Unsupported versions/required features fail explicitly; future old-version migrations belong before v1 schema admission, rather than accepting unknown formats speculatively. Optional JSON fields/extensions survive resaving an understood version. Additional asset families need a format/capability change; v1 rejects unknown archive paths.

Layer presentation, classification, source units/attributes/diagnostics, per-source interpretation configuration, object metadata and source-operation provenance are saved alongside authoritative resolved geometry. Preview/export use that saved geometry; reopening only reconstructs the syntax AST, never silently reinterprets source with a newer geometry engine. Analytical circles and signed bulge arcs, contour ownership, approximation flags and uncertainty budgets retain their numeric precision. JSON normalises signed zero, which has no physical distinction for coordinates/straight-edge bulges.

Resolved Gerber reference points travel with the saved geometry, including points assigned through the canvas context menu. Older projects can derive reference points from the source flash placements their saved geometry retained.

Copied/merged/artwork-only layers do not need fabricated source Gerber files. Editable replacements retain their first base, each operation's input, insertion/removal masks, enabled state and adjustment recipe, independently of undo. Identical source/geometry/recipe assets are stored once; repeated DXF input is deduplicated independently of placement settings. Current geometry is saved for every layer to protect saved artwork from later interpreter changes.

Rejected Gerber layers retain their source and saved diagnostics, including parser budget failures. Only ready Gerber layers rebuild parser provenance.

Camera position/zoom, named measurements and active layer are restored. Measurement pick owners are referenced by stable layer/item keys and reconstructed against reopened immutable geometry; edits retain existing measurement invalidation behaviour. SVG/DXF/PDF/ZIP export settings are restored. Dock widths, temporary tool forms/selections/search results, clipboard, undo/redo, parser ASTs, timings and renderer/spatial caches are excluded.

Projects with pick and place files declare `pick-and-place-centroids-v1` and save their names, visibility, aligned world-mm points, headings and imported fields in the manifest. [Import and alignment](IMPORT_AND_LAYERS.md#pick-and-place-centroids)

## Admission and resource policy

Projects are bounded to 32 MB compressed, 128 MB expanded, 32 MB per member, 4096 members and a 2000:1 declared expansion ratio. Historical Gerber and replacement DXF sources remain bounded to 1 MB each. Existing Gerber ZIP import keeps its separate smaller limits. ZIP structural/local/central/overlap/path/CRC checks run before schema admission; inflation checks actual output against declared bounds. Duplicate entries, missing references and asset SHA-256 mismatches fail. Hashes detect corruption; they are not signatures or authenticity guarantees.

The codec limits the combined size of distinct reconstructed recipe strings to the configured project total, charging two bytes per UTF-16 code unit on save and open. Operations sharing a recipe asset reuse its string. Different recipes that embed the same source each count towards the limit. Occurrence references are checked against each operation’s input geometry.

JSON is bounded to depth 64 and two million visited nodes per document. Non-finite numbers fail. Prototype-sensitive names are allowed only as Gerber attribute names with string-array values in the layer and source-provenance dictionaries. Schemas bound layers, operations (32/layer), measurements (100), geometry/provenance and recipes. Analytic bounds, area summaries and contour parent ownership are checked before publication. This is structural admission, not general geometric self-intersection proof or independent fixture approval. Existing geometry/export resource guards continue to apply when opened artwork is queried or edited. Save checks the JSON budget before serialising shared provenance and applies the same schema and archive admission without allocating another fully decoded project.

No geometry/export format support is expanded by project persistence. Approved Gerber fixtures remain unchanged; round-trip tests use their existing independent physical expectations.

## Browser preferences and layer drawing styles

Application export defaults, dock widths/split ratios, matching tolerance, snapping, grid and origin visibility are stored as versioned browser preferences. The v1 project export-settings snapshot remains readable for compatibility, but opening/newing projects does not replace browser preferences and preference changes do not mark artwork dirty. Each layer optionally records `viewMode` (`filled` or `outlines`); absent fields in older projects mean filled. This is preview presentation only, independent of explicit SVG/DXF/PDF export modes. Copies/transfers retain their source style; merged new layers start filled.
