# Gerber Studio

Desktop browser application for inspecting Gerber artwork and exporting SVG, DXF and PDF. Files are processed locally in the browser. The workspace requires at least 1200 × 640 CSS pixels.

## Requirements

- Node.js 22.14 or later and pnpm 12.3.4.
- Python 3.12 or later on PATH for the fixture migration regression (standard library only).

## Development

```sh
pnpm install --frozen-lockfile
pnpm build:packages
pnpm dev
```

Open http://localhost:3000.

## Production

```sh
pnpm build
pnpm start
```

## Checks

```sh
pnpm test
pnpm test:reference
pnpm typecheck
pnpm lint
```

The product tests include geometry, parser, exporter and simulated UI tests. They do not launch a browser. Frozen reference fixtures retain their integrity and provenance records; historical development workflow checks are excluded.

This is a pnpm workspace. The standalone Gerber parser is in packages/gerber-parser. Resource and compatibility settings are in gerber.config.ts. Keep pnpm's minimum release age policy enabled.

MIT licence; see LICENSE. Dependency licences remain those of their respective authors.
