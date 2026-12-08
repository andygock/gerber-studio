# Gerber resource and compatibility configuration

Edit `gerber.config.ts` at the repository root, then rebuild/restart the app. The project build copies this policy into the shared package used by the direct importer, browser Workers and local MCP sidecar. This configuration is local; files are not uploaded.

## Resource settings

The commented TypeScript configuration replaces the old JSON file; do not keep a second JSON copy. Each variable is documented beside its value. This is developer-owned build configuration, never code loaded from an imported file/project. `packages/project/src/import/config.ts` validates and freezes it for both adapters. Rebuild and restart the web app or MCP sidecar after changing it.

All count/byte budgets must be positive safe integers. Unknown keys, non-object groups, zero, fractions, negative and non-finite values fail validation. Missing interpretation fields use portable defaults; omitted app groups/fields use the shipped root policy. The standalone parser, interpreter and geometry packages use per-call options so concurrent imports cannot change each other's policy.

MB means 1,000,000 bytes. To admit a larger source, raise both `imports.bytes` and `maxSourceLength`, then check the independent command, expanded-operation, geometry and archive budgets. Increased limits can increase memory/time. Numerical tolerances and clipping arithmetic are not configurable resource caps.

| Variable | Default | Scope and enforcement |
| --- | ---: | --- |
| `imports.workers` | 8 | Maximum simultaneous artwork imports (1–8). The app leaves one reported logical processor available for the UI where possible. Lower values reduce peak memory from concurrent geometry jobs and result copies. |
| `imports.files` | 32 | Workspace layer capacity including existing/rejected rows, root input count per batch. Import adapters, layer-create/copy UI and project layer schema. |
| `imports.bytes` | 1,000,000 | Declared file bytes and actual decoded characters for ordinary artwork and replacement sources. `import/board.ts`, `project/codec.ts`. |
| `imports.svgBytes` | 60,000,000 | Standalone board SVG interchange and original SVG layer sources in saved projects. Keep this aligned with the bundled validator's board SVG cap. Ordinary SVG normalisation uses a 1 MB cap. |
| `imports.totalBytes` | 8,000,000 | Cumulative input and expanded bytes per batch. A batch containing a loose SVG can use the larger SVG budget. ZIP transport keeps its own limits. `import/board.ts`, `import/archive.ts`. |
| `zip.compressed` | 8,000,000 | Compressed Gerber archive bytes. |
| `zip.total` | 8,000,000 | Declared/actual expanded bytes across Gerber ZIP members. |
| `zip.entry` | 1,000,000 | Declared/actual expanded bytes per member; extracted Gerbers also obey `imports.bytes`. |
| `zip.entries` | 128 | Directory entries, including directories. |
| `zip.ratio` | 100 | Maximum declared uncompressed/compressed ratio per member. |
| `project.compressed` | 32,000,000 | Saved/opened compressed project bytes. |
| `project.total` | 128,000,000 | Expanded project bytes across assets/manifest. |
| `project.entry` | 32,000,000 | Expanded bytes per project member. Original SVG source members use `imports.svgBytes`. |
| `project.entries` | 4096 | Maximum project archive entries. |
| `project.ratio` | 2000 | Per-member expansion ratio for repetitive artwork. |
| `maxSourceLength` | 1,000,000 | Parser characters for strings / bytes for Uint8Array; interpretation and project syntax reconstruction. |
| `maxCommands` | 40,000 | Parser command/extended-block statement budget per source. |
| `maxDiagnostics` | 1000 | Parser diagnostic budget; exhaustion fails as incomplete input. Interpreter diagnostics remain separately reported. |
| `maxExpandedExposures` | 40,000 | Expanded operations per layer/aperture/repeat frame, including aperture-local and final Boolean resolution. |
| `maxRegionVertices` | 20,000 | Vertices across a region under construction; transformed regions share the budget. |
| `maxGeometryVertices` | 4,000,000 | Aggregate tessellated input, intermediate Boolean output and aggregate resolved output per resolution. Also contour counts/project geometry arrays. |
| `maxMacroPrimitives` | 1000 | Primitive groups in an instantiated aperture macro; assignments/comments do not count. |
| `maxMoireOperations` | 998 | Ring dark/clear operations plus crosshairs in one moire primitive. The final clear/crosshairs now also count. |
| `maxCoordinateMm` | 25,400,000 | Absolute decoded X/Y/I/J and aperture or macro coordinate and dimension magnitude in mm. Also applies to configured negative-image frames. Covers every FS66 input word, including ±999,999.999999 in. |

`import/zip.ts` receives Gerber/project archive budgets; structural ZIP/CRC/path validation stays unchanged. `gerber-interpreter/src/options.ts` validates interpretation policy and defines portable defaults. `index.ts` passes parsing budgets to the standalone parser and geometry budgets to `geometry/src/core.ts`; `apertures.ts` and `legacy.ts` propagate them into local resolution. Original enforcement points document their configuration source.

The coordinate maximum must stay within the fixed safe integer clipping envelope `(2 ** 51 - 1) / 1_000_000` mm. The standalone parser retains its independent 16,000,000-character/byte and 250,000-command defaults; interpreter callers can explicitly provide the new options. The app's configured values override package defaults.

Project save and open apply `imports.bytes` and `maxSourceLength` to original Gerber sources and `imports.svgBytes` to original SVG layers. Open reconstructs Gerber syntax using current command and diagnostic budgets and rejects resource-limited parsing before publishing the project. Historical interpretation settings remain available for provenance, and canonical artwork stays in the saved coordinate frame. Projects saved under higher budgets may fail on an installation with lower budgets.

Canonical geometry assets use a 4,700,000-node JSON limit on both save and open. Other project JSON retains its 2,000,000-node limit. The project archive total and compression limits apply to all members.

These settings cover Gerber admission and their project counterparts. Legacy anisotropic regions use the remaining region vertex budget for curve samples. Legacy swept arcs use the exposure limit and remaining geometry vertex budget. Export serialisation, matching and inspection, macro expression complexity and region-validation work retain separate budgets. Increasing workspace layers does not raise exporters' separate layer budgets.

Finite positive LS factors are admitted independently of their magnitude. The resulting material still has to fit the safe clipping grid and geometry budgets. The clipping integer envelope is ±(2⁵¹ − 1) at 1 nm per grid unit. The writer applies the separate FS66 word limit described in [vector interchange](VECTOR_INTERCHANGE.md).

## Compatibility and physical context

`maxArcDeviationMm` optionally caps source radius mismatch in physical millimetres. Accepted custom values are 0–1 mm. Zero requires exactly equal radii. The default G75 policy admits endpoint-preserving circular segments that stay within the source radial band and traverse it monotonically. A fitted segment must enclose the nominal source centre. An exterior nominal centre within one source radial deviation of the chord line is rejected as unstable. G74 retains a default 0.005 mm recovery budget and a maximum 1° quadrant overshoot. These checks govern source reconstruction separately from Boolean tolerance and resource limits.

`maxExpandedExposures` counts flashes/strokes after macro/block/repeat expansion. Raising it does not bypass geometry/source/command limits.

Macro-variable reassignment is allowed by default. Each assignment evaluates its right-hand side using the previous values, then replaces the variable. Reassignment produces a warning with the source span. Set `allowMacroVariableReassignment` to `false` to reject it. This includes modifier variables and local variables previously assigned in the macro.

`hideDeprecationWarnings` defaults to `true`, including when omitted. It hides historical syntax/format, deprecated attributes/rectangular strokes and aperture/macro-variable reassignment warnings in the layer panel. Set it to `false` to show them. Accepted arc rounding, redundant edges and exact retraces, compatible coordinate ordering and configured Standard Gerber context appear under **Notes** in the **Layer diagnostics** dialog, accessible from the layer context menu. Errors and warnings such as checksum mismatches appear in the layer panel. Export reports retain the original diagnostics. This setting applies to display only.

`stencilChecksUseGeometryTolerance` defaults to `false`. Stencil manufacturability checks compare measured values directly with their limits. Set it to `true` to include the recorded boundary allowance in threshold comparisons. This setting applies to the same checks in stencil edit analysis and reports. [Stencil preparation](STENCIL_PREPARATION.md#manufacturability-checks) describes the checks and the separate paste-release analysis.

The standalone interpreter accepts the interpretation options above. `hideDeprecationWarnings` and `stencilChecksUseGeometryTolerance` are application policy. The interpreter reads no files and has no app dependency. The standalone syntax parser has a separate `allowLegacySyntax: false` option for modern-only consumers. By default the interpreter skips unimplemented commands, warns at the source location and returns a provisional image if the remaining commands are valid. Use `skipUnknownCommands: false` when the workflow requires complete interpretation. Malformed recognised commands still raise errors.

`negativeImageBoundsMm` supplies a finite export frame in world millimetres for IPNEG, whose original background is unbounded. Without it conversion fails with a bounds-required diagnostic. The image is complemented and cropped to this frame after all image transforms:

```typescript
"negativeImageBoundsMm": {
  "min": { "x": -5, "y": -5 },
  "max": { "x": 5, "y": 5 }
}
```

`standardGerber` supplies the missing physical context for Standard Gerber/RS-274-D. External aperture-wheel file syntax was never standardised, so supply the definitions explicitly. Dimensions are in the configured source units; coordinates decode by the configured format. Source FS/MO can override initial context once. No format or aperture sizes are guessed:

```typescript
"standardGerber": {
  "units": "mm",
  "format": {
    "zeroSuppression": "leading",
    "notation": "absolute",
    "x": [2, 3],
    "y": [2, 3]
  },
  "apertures": { "10": { "template": "C", "modifiers": [2] } }
}
```

The wheel accepts C/R/O/P definitions and at most1000 entries. Known deprecated syntax is enabled by default. Exact ICAS, sequence metadata and explicit-decimal/no-suppression aliases carry warnings; short integer words in no-suppression formats fail as ambiguous. Only D01 can be modal. Old aperture-number redefinitions affect future objects; earlier exposures retain their old geometry. Unknown transforms remain fatal. See the recovery ledger for verified scope, limits and independent tool disagreements.
