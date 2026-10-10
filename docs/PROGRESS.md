# Project progress

**Status:** M01_COMPLETED
**Active milestone:** M01
**Last completed milestone:** M01
**Current branch:** main
**Last verified tag:** milestone/M01
**Last updated:** 2026-10-11 (Australia/Sydney)

## Current objective

Andy authorised completion of M01 and M02 with separate buildable checkpoints. M01 implementation has passed all applicable gates; prepare checkpoint and completion, then proceed to M02.

## Implemented and verified

Portable syntax parser; separate interpreter; frozen exact circle/rectangle/capsule geometry; Canvas preview; per-layer SVG artwork and R2013 DXF outlines. Multi-file drop and multiple picker share an import adapter; repeated/duplicate filenames retain independent IDs, diagnostics, units, visibility and colours. Layers use absolute mm coordinates and shared world bounds. ZIP/Excellon are explicitly rejected.

Approved F001–F003/F005/F006/A001 remain unchanged and pass physical bounds/area/topology checks. F004 (region/clear) is blocked until M03. Overlap/touch, rectangular strokes, arcs and advanced commands block geometry/export. Per-layer exports only; workers/viewer interaction refinements remain M04. Limits: 32 layers, 1 MB/file, 8 MB/batch.

## Tests executed

`pnpm milestone:verify M01` PASS, exit 0: lint/styles, strict typecheck, 22 unit tests, production build, reference reproducibility/hashes, isolated packed parser installation/Node ESM/strict types/browser bundle, 9 layer/vertical-slice tests, five independent SVG XML/raster comparisons, six reference DXF audits plus five production DXF audits/bounds/area/contours. Logs/fingerprint: `artifacts/milestones/M01/`. Initial strict float comparisons failed at ~1e-15 mm; assertions corrected to 1e-10 mm and full gate passed.

No browser automation requested or run. M01 browser checkbox is explicitly conditional under binding AGENTS policy; adapter tests and code review provide current import evidence, without claiming browser interaction validation. No remote commands/push/deployment. No fixture approvals or golden bytes altered.

## Next exact action

Commit buildable M01 checkpoint, run `pnpm milestone:complete M01`, then `pnpm milestone:start M02`. See living milestone reports for scope and evidence.
