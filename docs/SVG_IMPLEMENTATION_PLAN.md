# SVG implementation plan

Gerber Studio accepts static SVG artwork that can be converted to physical material with a declared coordinate frame and predictable geometry. A feature that cannot be resolved to compatible geometry must produce an import error. Ordinary exported SVG must remain viewable in other applications.

## Implementation checklist

- [x] Establish physical expectations for a CSS-styled stroke, local reference and clip fixture.
- [x] Add a pinned Rust usvg bridge and compile it to WebAssembly for local use.
- [x] Implement document checks for unsupported features, external resources and oversized input or reference expansion.
- [x] Add static vector normalisation with inline and stylesheet paint, local references, nested viewports, markers, strokes and clips.
- [x] Wire normalisation into file, replacement and aperture library imports through the existing cancellable Worker.
- [x] Add versioned board SVG metadata and verify it matches the displayed paths before restoring board coordinates, layers and contour topology.
- [x] Wire physical SVG downloads and ZIP exports through usvg validation before publication.
- [x] Verify the shipped WebAssembly with analytical import, rejection and board round-trip tests.
- [x] Document the supported subset and record verified inputs and tolerances.
- [x] Document the pinned upstream version, rebuild command and dependency update checks.
- [x] Run focused tests, type checks, format checks and the production build. Review the complete diff against `HEAD`.
- [x] Accept common SVG accessibility attributes and verify that they preserve imported geometry.
- [x] Accept XML whitespace and language settings, editor namespaces and non-geometric presentation hints.
- [x] Accept inherited SVG typography and preserve `em` geometry.
- [x] Outline live text with bundled fonts, identify substitutions and report missing glyphs.
- [x] Verify text geometry and the production font assets, then update the documented limits.
- [x] Raise the SVG boundary budget to 200,000 points and verify a file with 190,000 straight segments.
- [x] Run the full unit suite for SVG text support and rerun the focused SVG suites after raising the boundary budget.

## Compatibility rules

- Artwork is expressed as closed material boundaries. Interpret a visible stroke as its filled physical footprint. Keep holes and islands and preserve board coordinates for Gerber Studio exports.
- Resolve SVG styling and glyph outlines using local assets. Report font substitutions and missing glyphs. Report unsupported or invalid content, including raster images, scripts, animations, filters, alpha masks and flowed text.
- Keep original SVG text as source history. Use canonical board geometry for preview, edits and export.
- Check geometry against independently calculated bounds, area and topology. Compare renderable SVG with an independent renderer where useful.

## Why the bridge builds from Rust

The published resvg WASM package exposes normalised SVG, bounds and raster output. Published svg2usvg exposes normalised XML. The Rust bridge also converts strokes to material boundaries and checks inputs before usvg can discard unsupported features. This keeps the application-specific conversion in one place. The compiled module is tracked, so routine builds consume the prebuilt artefact. [Rebuild and update procedure](../CONTRIBUTING.md#svg-webassembly-maintenance).
