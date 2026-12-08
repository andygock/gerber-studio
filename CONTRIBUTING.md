# Contributing

Use Node.js 22.x (22.14 or later), 24.x or 26+, pnpm 12.3.4 and Python 3.12. Keep the workspace's pnpm minimum release age policy enabled. Install JavaScript dependencies with `pnpm install --frozen-lockfile`. For independent export checks, install the Python dependencies with `python -m pip install -r scripts/reference/requirements.txt`.

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:parser-package
pnpm test:mcp
pnpm test:reference
pnpm test:svg
pnpm test:dxf
pnpm test:vector-roundtrip
pnpm build
```

The product tests exercise the parser, geometry, exporters, workers and simulated UI. The parser package check packs it and installs it into an isolated offline consumer. The reference checks verify registered hashes and approval records. SVG and DXF checks compare production output with independent geometry and DXF read-back. The MCP suite launches the compiled sidecar over stdio and checks its saved files with the shared project codec. These commands run without browser automation.

## Sample vector round trips

Run `pnpm test:vector-roundtrip` from the repository root. Allow several minutes. The suite discovers every `.art` file in `samples/`, imports each through the workspace and compares the resolved material with DXF outlines, DXF filled HATCH, board SVG artwork and board SVG outlines reopened through the normal review or import path. It checks bounds, area, topology and every boundary. It also saves and reopens the imported SVG artwork in a project.

Set `GERBER_VECTOR_MEASURE=1` in the environment to print the serialised byte sizes, DXF coordinate and HATCH vertex counts and project geometry JSON node counts. The [measured limits and sample provenance](docs/REFERENCE_FIXTURES.md#beaglebone-black-sample-vector-round-trips--2026-12-08) record the limiting cases.

## SVG WebAssembly maintenance

The web build uses the tracked files in `apps/web/artwork/generated-svg-wasm`. Routine pnpm development and builds use those files directly. To rebuild the bridge, install Rust 1.99.0 with the `wasm32-unknown-unknown` target and wasm-pack 0.15.0, then run `node tools/svg-wasm/rebuild.mjs` from the repository root.

Upgrade usvg deliberately by reviewing its release notes, changing the exact dependency in `tools/svg-wasm/Cargo.toml`, and updating `tools/svg-wasm/Cargo.lock`. Review the resolved dependency licences, regenerate the glue and binary together, and run the SVG WASM tests, reference export tests and production web build. For a normaliser upgrade, compare bounds, area, contour ownership and rejection diagnostics against the existing fixtures before publishing the new binary.

## Import load benchmark

Run `pnpm bench:load` for a quick comparison using four BeagleBone Black layers covering copper, solder mask, paste and silkscreen. By default, each case runs once. Add `--full` to use all 13 [sample files](samples/README.md) and allow several minutes. For a before-and-after comparison, use `--runs 5 --warmups 1` with the same profile on both revisions.

- `single` loads `lyr3.art` into an empty board, or `lyr1.art` with `--full`.
- `sequential` adds each file in the selected profile as a separate import, in filename order, keeping previously imported layers in the board.
- `batch-1`, `batch-2` and `batch-4` import the same files as one batch at the specified worker concurrency. The full profile also offers `batch-8`. Each profile includes the app's effective concurrency for that batch size if it differs from the listed cases.

Use `--case NAME` to select individual cases. Repeat the flag to compare several. Use `--report PATH` to save a JSON report with per-file preparation, startup, processing and delivery timings alongside board timings, input hashes, load results and environment details. Compare the median and range on the same machine and Node.js version, with the same cases, sample hashes and run counts. The benchmark checks the layer order, successful loads and consistent per-layer results across cases.

The benchmark starts with in-memory `File` objects and runs the app's import adapter and Gerber worker code in Node.js. It includes worker messages, geometry processing and construction of the updated board. First publication means the first updated board is ready. Each measurement ends at board construction, before React updates and canvas drawing.

## Structure

- `apps/mcp` contains the local stdio sidecar. See the [MCP setup and tool contract](docs/MCP.md).
- `apps/web` contains the Next.js workspace and Workers. Follow the [CSS Modules and desktop workspace guidance](docs/STYLING.md).
- `packages` contains reusable components of the conversion pipeline. Keep the Gerber syntax parser independent of interpretation and rendering. Preview and exporters share the same resolved geometry. The project package also shares the archive codec and replay operations between the browser and Node adapters.
- `tests/fixtures` contains input and reference data. Independently establish the expected geometry before changing a golden, and document the method, tolerance, review and hashes in the [fixture register](docs/REFERENCE_FIXTURES.md).

Report reproducible issues with a small synthetic file where possible. Include the expected physical dimensions, original units, relevant diagnostics and the application or exporter that exhibits the issue.
