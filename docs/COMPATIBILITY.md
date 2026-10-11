# Verified interoperability and resource bounds

Evidence date: 2026-10-11. These results describe the recorded fixtures and tool versions, not general certification.

| Path | Evidence | Result and limit |
| --- | --- | --- |
| SVG, in-app Chromium | F013 two holes, F014 nested island, F026 thermal; mm/in | PASS physical CSS dimensions and independent material coverage; native SVG root sizes checked separately from screenshots. |
| SVG, Firefox 157.0.1 | Six standalone SVG comparisons; headless CLI with disposable profiles | PASS independent material coverage and absolute rendered silhouette size. Application interaction automation remains in-app. |
| SVG, Inkscape 1.4.4 | Six CLI physical-bounds queries and actual/reference PNG pairs | PASS physical mm/in dimensions, holes/islands/material; thermal stays within approved 0.005 mm boundary tolerance. |
| DXF, ezdxf 1.4.3 | Existing 22 advanced cases plus F042–F044, outlines/HATCH, mm/in | PASS closed boundaries, topology, signed bulge area, INSUNITS, ownership/audit; grouped exports retain distinct layers. |
| DXF, OpenSCAD 2021.01 | F014 nested outlines, three loops | PASS mm import, holes/island and 10 x 10 mm extent. Inch coordinates require explicit 25.4 scale; OpenSCAD assumes native coordinates are mm. HATCH unsupported by that importer. |
| Native CAD GUI | No supported native automation surface | NOT_RUN. Filled-HATCH GUI and application-specific layer display remain unclaimed. LibreCAD must not be launched. This optional platform coverage remains release documentation/follow-up, not a reported pass. |
| Gerber, gerbv 2.13.0 and tracespace | Existing independently approved references; new grids and ordered bridge | Representative differential evidence retained. Six advanced original-source gerbv disagreements remain quarantined. gerbv SVG text rounds to 0.001 inch; new SVG counts/order are supplemental, not 0.005 mm boundary proof. |
| Official Ucamco revision 2026.05 | Every .gbr in hash-verified local archive | 11 syntax passes, 11 supported interpretations. This is an acceptance/feature audit, not independent numerical truth or broad compliance. Official source bytes remain ignored pending redistribution review. |

Image comparisons use approved analytical references. Low-resolution browser/JPEG coverage permits 3.5% material-normalised difference to accommodate pixel phase, antialiasing and the thermal's existing approximation; measured maxima: Chromium 2.834%, Firefox 1.774%, Inkscape 0.651%. High-resolution geometry/export suites independently enforce area, bounds and topology. Browser physical measurements allow two boundary tolerances plus one 1/64 CSS-pixel layout quantum. In-app SVG screenshots are 438 x 305 physical pixels for the 460 x 320 CSS frame and are normalised only for relative image comparison; DOM dimensions provide physical-size evidence.

## Limits and benchmarks

Import: 32 retained rows including rejects; at most the available row capacity in root inputs is read/extracted (32 maximum), and a full workspace starts no Worker; 1 MB/source, 8 MB input/expanded batch, 20000 commands/layer, 10000 expanded exposures/layer by default (configurable via `maxExpandedExposures` in `gerber.config.json`). ZIP: 128 entries, 100:1 declared ratio, bounded streamed actual expansion and CRC/header/path checks; ZIP64/encryption/symlinks/nested archives explicitly fail. Semantically valid DEFLATE may include unused trailing member bytes; strict canonical compressed-stream validation is not claimed. No payload is executed or written to archive paths. Export: 32 layers, 8 MB/file and 32 MB aggregate. Import/archive/export Workers terminate on cancellation.

Geometry: 1 nm integer grid, default 0.005 mm bounded curve polygonisation, 200000 aggregate tessellated input vertices, 200000 resolved output vertices, safe integer coordinates. The complete exposure sequence is partitioned by conservative bounds with a 2 nm margin; clear operations and later bridges remain ordered. The original clipper resolves each connected group and keeps holes/exact curves. Global work budgets reject before accumulating unrelated groups.

The recorded 1000-circle Worker improved from 30319.90 ms to 108.70 ms; 500 annuli with 500 holes take 78.90 ms. Five-run local Node medians after aggregate preflight: grid 138.29 ms, bridge 0.69 ms, annuli 71.46 ms. `tests/performance/m08-benchmark.json` records hardware and samples. A 5 s local median ceiling leaves headroom for slower CI/load and detects the former repeated-global-clipping cost. It is not a universal latency guarantee. The reported cached draw 0.00 ms reflects timer precision; existing immutable Path2D caching is retained. No unmeasured peak-RAM or frame-rate guarantee.

## Provenance and licences

F042–F044 expectations were approved before production optimisation using analytical area/bounds/topology, independent ezdxf entity read-back and supplementary gerbv CLI. A separate Python non-seeking ZIP writer validates descriptor transport. Names/reviewer/date/hashes are recorded; production never establishes its own expected truth. Prior approved bytes and tags remain unchanged. M07's duplicate-count metadata clarification and added negative-circle external evidence are explicitly documented.

`tests/compatibility/m08-licences.json` inventories installed production/development dependency metadata against the lockfile: 181 packages, 14 licence groups. fflate 0.8.3 carries MIT; clipper-lib's BSL metadata means Boost Software License 1.0, confirmed by its source header, with embedded JSBN notices retained. Sharp native, Lightning CSS and caniuse metadata are recorded without relabelling. Keep dependency notices; the inventory does not grant redistribution permission. Own authored fixture programmes/containers are CC0. Official Ucamco sources stay outside Git. Release-specific notice packaging belongs to M09.

## Repeating checks

`pnpm test:hardening` runs fixed-seed parser/geometry/archive properties, independent SVG/DXF truth, local timing budgets, reproducible SVG comparison source hashes, captured tool-image coverage, licence lock fingerprint and real final Canvas samples. `pnpm test:e2e` validates current in-app evidence and contracts without launching a browser. Tool receipts preserve actual local runs; CI verifies them without claiming a fresh GUI/browser session. Optional fresh official audit: `pnpm exec tsx scripts/audit-official-advanced.ts artifacts/official-audit.json`, then review against the recorded audit. Native renderer refreshes use the commands/version evidence in the M08 report and official CLI documentation: https://firefox-source-docs.mozilla.org/browser/CommandLineParameters.html and https://wiki.inkscape.org/wiki/Using_the_Command_Line.
