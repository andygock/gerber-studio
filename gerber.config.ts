// Application policy. Edit this file, then rebuild/restart
// the app: Next.js bundles it into the UI and Workers; it is not read from imported files.
// See docs/GERBER_CONFIGURATION.md for enforcement points and standalone package options.
export default {
  // Layers include rejected rows and existing layers. Bytes are decimal, not MiB.
  imports: {
    // Lower this limit on memory-constrained browsers to reduce concurrent clipping and result copies.
    workers: 8,
    // Maximum workspace layers and root input files per batch.
    files: 32,
    // File bytes before reading, and decoded characters after reading.
    bytes: 1_000_000,
    // Board SVG includes both visible paths and exact contour metadata.
    svgBytes: 60_000_000,
    // Cumulative input/expanded bytes per import batch.
    totalBytes: 8_000_000,
  },
  // ZIP transport budgets apply before/during inflation; extracted files also obey imports.
  zip: {
    // Maximum compressed archive bytes.
    compressed: 8_000_000,
    // Maximum expanded bytes across archive members.
    total: 8_000_000,
    // Maximum expanded bytes per member.
    entry: 1_000_000,
    // Maximum directory entries, including directories.
    entries: 128,
    // Maximum declared uncompressed/compressed size ratio per member.
    ratio: 100,
  },
  // Projects carry canonical artwork as well as sources, hence larger archive budgets.
  // Original Gerber sources still obey imports.bytes and maxSourceLength below.
  project: {
    // Maximum saved/opened archive bytes.
    compressed: 32_000_000,
    // Maximum expanded project bytes.
    total: 128_000_000,
    // Maximum bytes per asset or manifest.
    entry: 32_000_000,
    // Maximum archive entries.
    entries: 4096,
    // Maximum per-member expansion ratio.
    ratio: 2000,
  },
  // Parser input characters (string) or bytes (Uint8Array).
  maxSourceLength: 1_000_000,
  // Parser command/extended-block statement budget per source.
  maxCommands: 40_000,
  // Parser diagnostic cap; exhaustion fails as incomplete input.
  maxDiagnostics: 1000,
  // Operations after macro/block/repeat expansion, per layer/frame.
  maxExpandedExposures: 40_000,
  // Vertices in a region under construction, including transformed regions.
  maxRegionVertices: 20_000,
  // Tessellation input and Boolean output vertex budgets per resolution.
  maxGeometryVertices: 4_000_000,
  // Non-comment primitive groups per instantiated aperture macro.
  maxMacroPrimitives: 1000,
  // Expanded ring/crosshair operations in one moire primitive.
  maxMoireOperations: 998,
  // Absolute source X/Y/I/J and macro dimension/coordinate magnitude, in mm.
  maxCoordinateMm: 25_400_000,
  // Hide known compatibility warnings in the panel; retain reports/errors.
  hideDeprecationWarnings: true,
  // Include recorded geometry uncertainty when comparing stencil measurements with limits.
  stencilChecksUseGeometryTolerance: false,
  // Accept documented historical forms with warnings.
  allowLegacySyntax: true,
  // Allow assignments to existing macro variables with warnings.
  allowMacroVariableReassignment: true,
  // Required finite world-mm min/max frame for unbounded IPNEG.
  negativeImageBoundsMm: null,
  // Optional RS-274-D units, coordinate format and explicit aperture wheel.
  standardGerber: null,
};
