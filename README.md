# Gerber Studio

## PDF export

Use **Export → Export visible PDF**, or a layer's **Layer actions → Export layer PDF** (including hidden layers). Each opens an export-options modal before downloading. All application PDFs use opaque black, with **Outline only (no fill)** as the default and **Filled artwork** available. Choose mm margins/outline width, artwork-sized/A4/A3 pages, orientation and actual size or labelled fit in the modal. For ZIPs choose PDF and Individual/Grouped in Export settings; the PDF ZIP command also opens the modal, and report.json accounts for hidden/rejected layers. Export uses the clicked resolved-artwork snapshot and runs locally in a cancellable Worker.

Actual size is the default. Paper overflow produces a diagnostic; choosing Fit is explicit and prints its scale below the artwork. Print at **Actual size / 100%** for dimensional output. PDF curves add at most 0.0001 mm to existing geometry approximation; lines retain physical dimensions. Page limits and independent scope are documented in [M13](docs/milestones/M13.md) and [coverage](docs/SPEC_COVERAGE.md). pdf-lib 1.17.1 is MIT-licensed. `pnpm test:pdf` checks vectors, independent pypdf/Poppler references and recorded native downloads; install the pinned Python reference requirements and Poppler first.

A local-first Gerber preview and SVG/DXF application, implemented one verified milestone at a time. M01 provides aligned multi-file import and exact circle/rectangle/circular-stroke preview and exports; M02 stabilises the portable parser, numeric/modal handling and package contract. M03 adds exact arcs, regions, ordered dark/clear Boolean resolution and hole topology. M04 adds an interactive desktop viewer, physical measurement, layer controls, grouped SVG artwork/outlines and cancellable Workers. See the milestone reports for completed gates and scope.

## Run locally

Requirements: Node 22.14+, pnpm 12.3.4, Python 3.12 and Git. Use pnpm for all JavaScript packages. The workspace preserves a seven-day minimum release age.

```powershell
pnpm install --frozen-lockfile
python -m venv .venv
.venv/Scripts/python -m pip install -r scripts/reference/requirements.txt
pnpm dev
```

On Linux/macOS use `.venv/bin/python` for the Python installation. Reference commands automatically select the local virtual environment. The app runs at `http://localhost:3000`. Files are read in browser memory; no upload endpoint is used. Choose or drop multiple Gerbers, zoom, pan, measure and inspect aligned layers. Export visible layers as grouped SVG artwork or outlines in mm/in, or export each layer as SVG/DXF. ZIP is explicitly unsupported until M07.

## Selection and matching

Choose a visible layer and use **Select**. Drag a marquee around complete pads, Shift-click/drag to add, or Ctrl-click/drag to toggle. The **Items** list provides keyboard selection. Choose **Find matches** to search that layer at any rotation, then select a result to focus it. Holes remain empty; touching artwork is one item and disconnected pieces can be selected together.

Patterns use 2–64 items with distinct centres. Matching compares physical geometry and spacing, with an adjustable tolerance in millimetres (default 0.010 mm); aperture IDs and metadata are ignored. Clicking a match highlights it and updates the coordinate readout without moving the view. Zoom, pan and centre remain under user control across match clicks, tool changes, imports and resizing. Use **Fit all** (F), zoom controls or pan gestures explicitly to change the view. Scaling/reflection are excluded. Approximate geometry can produce **Unverified at this tolerance**; resource limits produce **Incomplete**. Escape cancels an active gesture/search or clears selection/results. No modification features are included. See [M10](docs/milestones/M10.md) for scope, evidence and limits. `pnpm test:selection` checks the independent fixtures, interactions, Worker contracts and fresh browser evidence without launching a browser.

## Verification

Biome provides linting, import organisation and formatting. `pnpm lint` checks these plus the CSS Modules policy; `pnpm format` applies formatting and `pnpm format:check` checks it. Generated files and approved reference fixtures are excluded from Biome. Strict TypeScript checks remain separate.

```powershell
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm build
pnpm test:reference
pnpm test:dxf
pnpm test:parser-package
pnpm test:layers
pnpm test:svg
pnpm test:geometry
pnpm test:e2e
pnpm test:advanced
pnpm milestone:verify M06
```

The milestone command runs on the matching active milestone branch. F001–F006/A001 were approved by Andy on 2026-10-11; missing approval causes a refusal. `test:parser-package` installs a packed parser in isolation, checks Node ESM/strict declarations and executes a browser-platform bundle without Node/DOM globals. Layer and SVG/DXF tests compare against approved physical expectations. `test:e2e` runs DOM interaction/camera/Worker contracts and validates the recorded in-app browser evidence against production-source fingerprints and screenshot hashes. It does not launch another browser; changed production sources require refreshed authorised in-app checks. Fixture approval may be performed by the agent with recorded independent mathematics and unrelated-tool evidence.

The app uses CSS Modules and shared CSS custom properties; `pnpm check:styles` enforces the styling boundary. The parser package has ESM/declarations with no runtime dependencies or DOM/Node types. The public parser 0.2.0 has syntax-only command/diagnostic output; it does not compute geometry. BoardDocument/BoardLayer contracts preserve per-file state and absolute millimetre alignment; the File adapter contract lives only in the web app.

The interface targets desktop workstations only (minimum 1200 × 640 CSS pixels), with compact panels, restrained typography and functional copy. No mobile layout is planned. The binding [UI/UX requirements](docs/STYLING.md#uiux-design-requirements) apply to all future work.

## Reference workflow

`pnpm reference:generate` independently reconstructs seed command programmes and builds mathematical SVG/DXF candidates under ignored `artifacts/reference-candidate`. `pnpm reference:render` runs unrelated Tracespace rendering. Neither command writes approved truth. Explicit draft recording uses `scripts/reference/record-candidates.py`, which refuses approved manifests. `pnpm reference:acquire` downloads the official Ucamco resources locally and records an inventory; downloads are ignored pending rights review.

Review [the M00 packet](docs/reference-fixtures/M00-REVIEW.md), [fixture policy](docs/REFERENCE_FIXTURES.md) and [library audit](docs/decisions/ADR-002-library-audit.md). The six numerical expected geometry files retain their original physical truth; draft syntax was corrected to current-spec six-decimal coordinates and explicit linear plotting.

## Milestones

Use one ordinary checkout and one writer. Start, checkpoint, verify and complete with `pnpm milestone:<action> Mxx`. M00 started from a clean `main` baseline; checkpoints stay on the matching `milestone/Mxx` branch. Completion reruns gates, checks scoped changes and unchanged main, preserves separate buildable checkpoint commits through a fast-forward and creates an annotated tag. It never pushes remotely. M00–M02 have explicit gate lists; later milestones must add theirs. The CLI rejects unimplemented gate lists.

See [progress](docs/PROGRESS.md), [M04 ExecPlan](docs/milestones/M04.md), [implementation plan](docs/IMPLEMENTATION_PLAN.md) and [Git workflow](docs/GIT_MILESTONES.md). Stop after the authorised milestone scope; prerequisites must pass before a later milestone starts.

## Current conversion limits

Circle/rectangle flashes, circular-aperture linear and bounded circular strokes, regions and dark/clear polarity convert through shared resolved contours. Intact curves retain exact arcs; Boolean-modified curves record bounded approximation. Wide partial arc strokes, overlapping end caps and non-manifold point tangencies fail explicitly. M06 supports non-zero C/R/O/P apertures with contained circular holes, macro primitives 1/20/21/4/5/7 and arithmetic, nested AB, ordered SR, loaded transforms and X2/X3 metadata. Legacy primitives and zero-size apertures remain explicitly diagnosed. Coordinates remain absolute mm across files. The preview uses a shared millimetre camera with interactive zoom/pan and immutable cached paths; processing runs in Workers. Current limits are 32 layer rows/session (including rejected inputs), 1 MB/source, 8 MB/batch, 20,000 commands and 1,000 exposures/layer. In-app browser interaction and desktop screenshot evidence are recorded in the M04 report. CAD GUI interoperability remains unverified.

M05 adds grouped/per-layer R2013 outlines and filled normal HATCH in mm/in with deterministic distinct CAD layers. M06 adds advanced Gerber geometry and attribute inspection; 22 independent authored cases, 22 SVG checks and 88 DXF mode/unit read-backs are documented. The 11-programme official acceptance audit is distinct from numerical reference validation. Gerbv disagrees with six advanced original sources; explicit specification expansions and unrelated mathematical/CAD checks establish those expectations. OpenSCAD outlines import passed; filled HATCH GUI interoperability remains unclaimed. Enlarging already approximated block boundaries fails to preserve the error budget. See the M06 report for final gates and scope.

## Arc compatibility configuration

`gerber.config.json` sets `maxArcDeviationMm` to `0.005` (5 µm). This is the accepted difference between the source arc's start/end radii, in physical millimetres, independent of its FS coordinate precision. Set it between `0` and `1` mm; `0` requires equal radii apart from floating-point noise. Rebuild/restart after editing the bundled configuration. Standalone interpreter callers can pass the same option.

Accepted rounded arcs preserve exact endpoints and stay inside the source radial band. Warnings report the measured deviation; rejected arcs report the limit and directed sweep. This setting does not change the existing Boolean/export approximation budget or bypass unsupported geometry.

Legacy mode also recovers quarter-arcs marginally beyond G74's 90° limit, within the source-deviation budget and a 1° maximum excess. `ARC_QUADRANT_ROUNDING` reports this non-standard recovery. A valid centre candidate always takes precedence. Set `allowLegacySyntax` to `false` or `maxArcDeviationMm` to `0` to disable this exception.
