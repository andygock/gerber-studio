# Gerber compatibility configuration

Edit `gerber.config.json` at the repository root, then rebuild/restart the app. The direct importer and Gerber Worker bundle the same file. This configuration is local; files are not uploaded.

```json
{
  "maxExpandedExposures": 10000,
  "hideDeprecationWarnings": true,
  "allowMacroVariableReassignment": true,
  "negativeImageBoundsMm": null,
  "standardGerber": null
}
```

`maxExpandedExposures` limits expanded geometry operations per layer and per aperture/repeat frame. It defaults to 10,000 when omitted and must be a positive safe integer. Flashes and strokes count as operations; aperture blocks and step-and-repeat can multiply the count. Both import paths pass this setting through interpretation and final geometry resolution. Standalone interpreter callers can supply the same option. Other resource limits, including the 200,000 tessellated-vertex budget and source/command limits, still apply; increasing this setting can increase processing time and memory use.

Macro-variable reassignment is allowed by default. Each assignment evaluates its right-hand side using the previous values, then replaces the variable. Reassignment produces a warning with the source span. Set `allowMacroVariableReassignment` to `false` to reject it. This includes modifier variables and local variables previously assigned in the macro.

`hideDeprecationWarnings` defaults to `true`, including when omitted. It hides historical syntax/format, deprecated attributes/rectangular strokes and aperture/macro-variable reassignment warnings in the layer panel. Set it to `false` to show them. Other warnings and all errors remain visible; full diagnostics remain available in export reports. This is an app display setting and does not change parsing or geometry.

The standalone interpreter accepts the interpretation options above, excluding the app-only `hideDeprecationWarnings`; it does not read files or depend on the app. The standalone syntax parser has a separate `allowLegacySyntax: false` option for modern-only consumers. Unknown geometry-changing commands remain errors.

`negativeImageBoundsMm` supplies a finite export frame in world millimetres for IPNEG, whose original background is unbounded. Without it conversion fails with a bounds-required diagnostic. The image is complemented and cropped to this frame after all image transforms:

```json
"negativeImageBoundsMm": {
  "min": { "x": -5, "y": -5 },
  "max": { "x": 5, "y": 5 }
}
```

`standardGerber` supplies the missing physical context for Standard Gerber/RS-274-D. External aperture-wheel file syntax was never standardised, so supply the definitions explicitly. Dimensions are in the configured source units; coordinates decode by the configured format. Source FS/MO can override initial context once. No format or aperture sizes are guessed:

```json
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
