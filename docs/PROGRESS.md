# Project progress

**Status:** M02_COMPLETED
**Active milestone:** M02
**Last completed milestone:** M02
**Current branch:** main
**Last verified tag:** milestone/M02
**Last updated:** 2026-10-11 (Australia/Sydney)

## Current objective

Andy authorised M01 and M02 with separate buildable checkpoints. M01 is completed/tagged. M02's full gate and final expanded 84-test suite pass; checkpoint and completion are prepared. Stop after M02; M03 is not authorised.

## Implemented and verified

M01: independent aligned multi-file import, layer visibility/diagnostics, Canvas preview, shared frozen exact C/R flash and circular-stroke geometry, per-layer SVG artwork and R2013 DXF outlines. Checkpoint c65416d; standalone main milestone commit 601183c and annotated milestone/M01. All nine mandatory gates passed.

M02: portable public parser 0.1.0, ASCII string/byte input, exact spans/lexemes, grouped parameters and macro statements, expression syntax, standard AD validation, coordinate compatibility formats, modal state, source/command/diagnostic/shape limits and isolated packaging. Four hash-verified official corpus syntax examples pass locally. No approved reference bytes or review state changed. New syntax table is manually specified draft regression evidence and has a manifest checksum.

## Tests executed

M01 full verification/completion: PASS, 22 unit tests, packed standalone parser, aligned layer integration, production build, five SVG XML/raster comparisons, five production DXF audits and six independent reference DXF audits, physical bounds/area/topology and reference hashes. Evidence: artifacts/milestones/M01.

M02 initial `pnpm milestone:verify M02`: PASS, nine gates, 82 unit tests. Subsequent CR-only span/shape-limit tests: focused PASS, 70 parser/layer tests, including 1,000 malformed cases and 300 signed mm/in round trips. Final expanded `pnpm test:unit` PASS, exit 0, 84 tests including Git-hook recovery. A completion attempt also passed all nine checks, then correctly refused integration because final Markdown whitespace correction changed its source fingerprint. The branch/checkpoint was preserved; completion reruns the corrected tree. Production build, strict types, frozen pnpm install/peers, packed consumer/browser-bundle VM execution and four official syntax cases PASS. Initial strict JSON import and stale-dist CR regression failures were corrected; tests rebuild packages first. Evidence: artifacts/milestones/M02; local official archive is ignored and hash-checked. CI configuration updated, with no remote CI run claimed.

## Limitations

Geometry remains the verified M01 disjoint C/R/round-stroke subset. Overlap/touch, clear polarity, regions, arcs, O/P/hole apertures, macros, transforms and geometry-changing metadata remain explicitly blocked. ARC/region recognition is not geometry support. Worker processing, interactive viewer and advanced exports remain later milestones. Browser interaction automation was not requested/run under the binding policy; browser bundle VM execution tests portability only. No CAD GUI, remote execution/push/deployment or new fixture approval claimed.

## Next exact action

After successful `pnpm milestone:complete M02`, stop. M03 is not authorised; its first step is fixture design/independent review for precision geometry. If completion fails, resume the failed gate recorded in artifacts/milestones/M02. See M02 report for exact scope and evidence.
