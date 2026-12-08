# Local MCP sidecar

The Gerber Studio MCP sidecar is a Node executable launched by an MCP client over stdio. Each process has one open project. Edits stay in memory until you save a new `.gerberstudio` file. The web workspace opens the same project format.

## Windows setup

From the repository root, install with the workspace lockfile and build the sidecar and its workspace dependencies.

```powershell
pnpm install --frozen-lockfile
pnpm --filter "@gerber-studio/mcp..." build
```

Use an existing local project directory on a filesystem that supports hard links, such as NTFS. Give the client the absolute path to the built script and to that directory. A client that reads an `mcpServers` JSON configuration can use this example.

```json
{
  "mcpServers": {
    "gerber-studio": {
      "command": "node",
      "args": [
        "S:\\www.temp\\gerber-studio\\apps\\mcp\\dist\\index.js",
        "--project-dir",
        "C:\\Users\\andy\\Documents\\Gerber Projects"
      ]
    }
  }
}
```

Use the full path to `node.exe` if the MCP client has a separate PATH. Put existing project files in the configured directory or a subdirectory. Supply relative `.gerberstudio` paths in tool calls, for example `review/stencil.gerberstudio`. Parent directories must exist. The sidecar checks resolved paths, including Windows junctions and symlinks. Use a directory whose files and links are controlled by trusted local users.

## Workflows

### Make an editable rectangle

1. Call `create_project`. Keep the returned `projectId` and `revision`.
2. Call `preview_edit` with those identifiers and this `edit` object.

   ```json
   {
     "kind": "create_rectangle",
     "originMm": { "x": 0, "y": 0 },
     "widthMm": 20,
     "heightMm": 10,
     "layerName": "Rectangle"
   }
   ```

3. Check the preview for a 200 mm² area and bounds from (0, 0) to (20, 10) mm. Call `apply_edit` with the same project revision and the returned `proposalId`.
4. Call `save_project_as` with the new revision and `rectangle.gerberstudio`. Open that file in Gerber Studio and select the drawing to edit it. The circle operation takes `kind: "create_circle"`, `centreMm` and `radiusMm`. Both shapes accept an optional layer name.

### Reduce a stencil aperture by 5% of its area

1. Call `open_project` with the relative path to a browser-saved stencil project. Call `inspect_project` to find the intended layer. Request `aperturePage: { "layerId": "<layer ID>" }` with the project ID to locate the opening by its bounds and get its `apertureId` from the returned item `id`. Use `nextOffset` for subsequent pages.
2. Call `preview_edit` at the inspected revision with `kind: "reduce_aperture_area"`, the `layerId`, `apertureId` and `areaReductionPercent: 5`. The opening keeps 95% of its original area and scales about its aperture frame by √0.95 in each dimension. The preview reports the resulting aperture and whole-layer measurements and any geometry warnings.
3. Apply the proposal and save the new revision under a separate filename. Open the saved project in Gerber Studio to review the replacement in the layer's edit history.

This operation targets a resolved opening on a ready layer. Drawings, drill and profile layers, negative images, provisional artwork and layers at their replacement limit are ineligible. Aperture IDs belong to the inspected revision and can change after an edit.

### Find apertures and preview a batch

Call `find_apertures` with the project ID, revision and layer ID. Add any combination of `filters.widthMm`, `filters.heightMm`, `filters.areaMm2`, `filters.shape` and `filters.dcode`. Ranges have inclusive `min` and `max` values. Width and height measure the board X and Y spans. Shape describes the outer boundary as `circle`, `rectangle` or `other`. D-codes are layer-local and appear when the source association is available. Use `nextOffset` to page through matches.

Review the returned IDs and pass them as `apertureIds` to `preview_edit` with `kind: "reduce_aperture_area_batch"` and `areaReductionPercent`. All targets must belong to the same inspected layer and revision. Each preview accepts up to 500 unique IDs. The response lists accepted and skipped IDs, gives a reason for every skip, and measures the accepted masks and resulting layer. Review the accepted set before applying it as one operation and one revision. If every opening is skipped, the preview reports `proposalId: null` and keeps the layer unchanged.

### Apply a library pattern or stencil preset

1. Export an aperture library backup from Gerber Studio and place the `.gsaplib` file in the configured project directory.
2. Call `search_library` with the relative backup `path`. Use `query` for case-insensitive word matching and `kind` to filter `pattern` or `stencil_preset`. Search returns current revisions by default. Pass an `entryId` to search that entry’s full revision history. No open project is required.
3. Find and review target openings with `find_apertures`. Call `preview_edit` with the project ID and revision and an edit containing `kind`, `layerId`, `apertureIds` and `library: { "path": "shapes.gsaplib", "entryId": "<entry ID>", "revisionId": "<revision ID>" }`.
4. Use `kind: "apply_library_pattern"` to replace each chosen opening with the saved geometry at its original scale. Each placement aligns the pattern's saved anchor to the centre of that opening’s bounds. Optional `rotationDegrees` rotates anticlockwise in board coordinates about the anchor. Use `kind: "apply_stencil_preset"` to apply the saved parameters to each opening. The library summary flags presets that require reviewed copper or pair references. Openings that cannot fit an eligible preset appear in the skipped list.
5. Apply the preview and save a new project. Gerber Studio can adjust saved operations from their embedded geometry or parameters. The backup is read during search and preview. Apply uses the stored preview snapshot.

## Session and client data

| Tool | Result sent to the client |
| --- | --- |
| `create_project`, `open_project` | Project ID and revision 0 |
| `inspect_project` | Current revision, selected layer ID, board bounds, layer IDs, names, types, classifications, original units, topology and edit counts, stencil eligibility and diagnostic counts with up to eight shortened messages per layer. The optional aperture page returns up to 50 resolved opening IDs with physical measurements. |
| `find_apertures` | Project revision, total match count and up to 50 opening IDs with measurements, shape and any retained source D-code. |
| `search_library` | Library ID, match count and up to 50 entry names, tags, entry and revision IDs, local dimensions, and anchor or preset eligibility. |
| `preview_edit`, `apply_edit` | Project revision, proposal ID, affected layer and drawing or aperture IDs, before-and-after bounds, area, component and hole counts, geometry tolerance and warnings. Aperture previews also report target measurements separately from the layer. Batch results include accepted IDs and skipped IDs with reasons. Library edits identify the selected revision. |
| `save_project_as` | Project ID, saved revision and relative output path |
| `close_project` | Project ID and close confirmation |

Results are available as structured JSON and as equivalent text for clients that consume MCP text content. These summaries can disclose layer names, positions, dimensions and source-derived diagnostic text to the configured client. Source assets, complete contours, library backups and project archives stay on the local machine. The client determines how its AI receives or retains tool results. The sidecar uses millimetres and square millimetres, with +Y up.

Close the current project before opening or creating another. Closing discards unsaved edits and previews. The server keeps the four most recent previews and clears them when an edit advances the revision. Apply uses the previewed geometry as-is. Editing a layer invalidates saved pins that reference its earlier geometry.

The sidecar serialises work within each process. The shared archive limits apply on open and save. Cancellation before an edit or file publication leaves the current revision available. A save encodes and reopens the archive for validation, then publishes it atomically under a new name. An existing destination wins any race for its name. Protocol messages go to stdout and process diagnostics go to stderr.

Run `pnpm test:mcp` to build and run the child-process integration tests. The [MCP TypeScript server guide](https://ts.sdk.modelcontextprotocol.io/server) describes stdio setup.
