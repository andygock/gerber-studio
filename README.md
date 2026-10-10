# Gerber Studio

A local-first Gerber preview and SVG/DXF application, implemented one verified milestone at a time. **M00 foundation and fixture review are verified.** This build has a styled Next.js workspace shell, portable parser types and independent reference tooling. Gerber import, parsing, preview and conversion are not yet available; they begin in M01.

## Run locally

Requirements: Node 22.14+, pnpm 12.3.4, Python 3.12 and Git. Use pnpm for all JavaScript packages. The workspace preserves a seven-day minimum release age.

```powershell
pnpm install --frozen-lockfile
python -m venv .venv
.venv/Scripts/python -m pip install -r scripts/reference/requirements.txt
pnpm dev
```

On Linux/macOS use `.venv/bin/python` for the Python installation. Reference commands automatically select the local virtual environment. The app runs at `http://localhost:3000`. Files stay local; the foundation has no upload/import endpoint.

## Verification

Biome provides linting, import organisation and formatting. `pnpm lint` checks these plus the CSS Modules policy; `pnpm format` applies formatting and `pnpm format:check` checks it. Generated files and approved reference fixtures are excluded from Biome. Strict TypeScript checks remain separate.

```powershell
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm build
pnpm test:reference
pnpm test:dxf
pnpm milestone:verify M00
```

The milestone command runs on the matching active milestone branch. F001–F006/A001 were approved by Andy on 2026-10-11; missing approval causes a refusal. `test:parser-package`, `test:layers` and `test:e2e` explicitly return NOT_IMPLEMENTED (exit 2), rather than pretending to pass. Browser checks are configured but run only when explicitly requested, using the in-app browser under this repository's agent policy.

The app uses CSS Modules and shared CSS custom properties; `pnpm check:styles` enforces the styling boundary. The parser package has ESM/declarations with no runtime dependencies or DOM/Node types. Its implementation is not available in M00. BoardDocument/BoardLayer contracts preserve per-file state and absolute millimetre alignment; the File adapter contract lives only in the web app.

The interface targets desktop workstations only (minimum 1200 × 640 CSS pixels), with compact panels, restrained typography and functional copy. No mobile layout is planned. The binding [UI/UX requirements](docs/STYLING.md#uiux-design-requirements) apply to all future work.

## Reference workflow

`pnpm reference:generate` independently reconstructs seed command programmes and builds mathematical SVG/DXF candidates under ignored `artifacts/reference-candidate`. `pnpm reference:render` runs unrelated Tracespace rendering. Neither command writes approved truth. Explicit draft recording uses `scripts/reference/record-candidates.py`, which refuses approved manifests. `pnpm reference:acquire` downloads the official Ucamco resources locally and records an inventory; downloads are ignored pending rights review.

Review [the M00 packet](docs/reference-fixtures/M00-REVIEW.md), [fixture policy](docs/REFERENCE_FIXTURES.md) and [library audit](docs/decisions/ADR-002-library-audit.md). The six numerical expected geometry files retain their original physical truth; draft syntax was corrected to current-spec six-decimal coordinates and explicit linear plotting.

## Milestones

Use one ordinary checkout and one writer. Start, checkpoint, verify and complete with `pnpm milestone:<action> Mxx`. M00 started from a clean `main` baseline; checkpoints stay on `milestone/M00`. Completion reruns gates, checks scoped changes and unchanged main, squashes to one milestone commit and creates an annotated tag. It never pushes remotely. Later milestones must add their own verification gates; the CLI rejects unimplemented gate lists.

See [progress](docs/PROGRESS.md), [M00 ExecPlan](docs/milestones/M00.md), [implementation plan](docs/IMPLEMENTATION_PLAN.md) and [Git workflow](docs/GIT_MILESTONES.md). Do not begin M01 until M00's approval/completion gates pass.
