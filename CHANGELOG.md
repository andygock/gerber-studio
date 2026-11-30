# Changelog

## Initial public source — 2026-12-01

- Import Gerber files and ZIP archives as independently aligned layers. Inspect layer geometry, apertures, measurements and diagnostics.
- Export SVG, DXF, PDF and Gerber from the resolved artwork. Preserve identifiable source flash reference points in Gerber output.
- Save and reopen local projects. Use scalable viewing, precision drawing, transforms, snapping and arrays to edit artwork.
- Prepare solder paste stencils with pad recipes, window panes, checks and reports. Store and reuse aperture library entries.
- Import and align pick-and-place centroids and export placement maps.
- Build and test the standalone TypeScript Gerber parser independently of the browser workspace.

See the [coverage matrix](docs/SPEC_COVERAGE.md) for supported Gerber semantics and [compatibility notes](docs/COMPATIBILITY.md) for known limits.
