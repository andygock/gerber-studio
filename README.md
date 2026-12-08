# Gerber Studio

Gerber Studio is a desktop browser workspace for inspecting and editing PCB artwork and preparing solder paste stencils. Artwork and project files are processed locally in the browser.

## Run locally

Use Node.js 22.x (22.14 or later), 24.x or 26+ and pnpm 12.3.4. The workspace requires at least 1200 × 640 CSS pixels.

```sh
pnpm install --frozen-lockfile
pnpm build:packages
pnpm dev
```

Open [the local workspace](http://localhost:3000). Drop [the two synthetic example layers](tests/fixtures/archives/a001-aligned-mixed-units.zip) together as a ZIP, or download the [millimetre layer](tests/fixtures/gerber/f005-layer-mm-rectangle.gbr) and [inch layer](tests/fixtures/gerber/f006-layer-inch-circle.gbr) individually. Both layers share the same board coordinates.

## Workflows

- [Import and inspect aligned layers](docs/IMPORT_AND_LAYERS.md), with per-layer diagnostics, dimensions, and pick-and-place overlays.
- [Draw and edit artwork](docs/ARTWORK_EDITING.md), including precision drawing, pattern matching and aperture replacement.
- [Prepare a stencil](docs/STENCIL_PREPARATION.md) with pad adjustments, window panes, design checks and a reusable [aperture library](docs/APERTURE_LIBRARY.md).
- Export SVG, DXF, PDF or Gerber. Check the [format limits](docs/VECTOR_INTERCHANGE.md) and [Gerber coverage](docs/SPEC_COVERAGE.md) before using an export downstream.
- [Save and reopen a local project](docs/PROJECT_FILES.md) to preserve the working artwork, layer settings and measurements.
- [Use the local MCP sidecar](docs/MCP.md) to create editable drawings and preview stencil aperture reductions from an MCP client.

Browser downloads save exports and projects. The aperture library and workspace preferences use browser storage. Back up library entries from the Library before clearing site data.

## Production and development

```sh
pnpm build
pnpm start
```

See [contributing](CONTRIBUTING.md) for the full verification commands and [compatibility](docs/COMPATIBILITY.md) for the scope of the evidence. The standalone TypeScript [Gerber parser](packages/gerber-parser/README.md) has an independent [consumer example](examples/parser-consumer/README.md).

Gerber Studio source is released under the [MIT licence](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for dependency and fixture provenance.
