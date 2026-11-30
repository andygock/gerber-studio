# Contributing

Use Node.js 22.x (22.14 or later), 24.x or 26+, pnpm 12.3.4 and Python 3.12. Keep the workspace's pnpm minimum release age policy enabled. Install JavaScript dependencies with `pnpm install --frozen-lockfile`. For independent export checks, install the Python dependencies with `python -m pip install -r scripts/reference/requirements.txt`.

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:parser-package
pnpm test:reference
pnpm test:svg
pnpm test:dxf
pnpm build
```

The product tests exercise the parser, geometry, exporters, workers and simulated UI. The parser package check packs it and installs it into an isolated offline consumer. The reference checks verify registered hashes and approval records. SVG and DXF checks compare production output with independent geometry and DXF read-back. These commands run without browser automation.

## Structure

- `apps/web` contains the Next.js workspace and Workers. Follow the [CSS Modules and desktop workspace guidance](docs/STYLING.md).
- `packages` contains reusable components of the conversion pipeline. Keep the Gerber syntax parser independent of interpretation and rendering. Preview and exporters share the same resolved geometry.
- `tests/fixtures` contains input and reference data. Independently establish the expected geometry before changing a golden, and document the method, tolerance, review and hashes in the [fixture register](docs/REFERENCE_FIXTURES.md).

Report reproducible issues with a small synthetic file where possible. Include the expected physical dimensions, original units, relevant diagnostics and the application or exporter that exhibits the issue.
