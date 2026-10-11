# Gerber Studio test and verification policy

**M01/M02 tooling implemented:** lint/styles, strict types, unit/property suites, packed parser/isolated browser-bundle execution, aligned import adapters, independent SVG XML/raster checks, reference integrity and production/reference ezdxf read-back. M04 adds authorised in-app browser interaction/screenshot evidence, DOM handler tests and a production fingerprint gate.

**Styling checks:** `pnpm check:styles` rejects prohibited dependencies/config/directives, non-module feature CSS and component selectors in globals. Use CSS Modules; see `docs/STYLING.md`. Andy’s standing authorisation permits necessary milestone browser checks without repeated approval; use the in-app browser. No browser smoke test is required or run for the M00 static shell. Later interaction/visual acceptance must record any mandatory browser check not run.

## Tiers

**Code tooling:** Biome is the sole JavaScript/TypeScript/CSS/JSON linter and formatter. `pnpm lint` runs `biome check . --error-on-warnings` and the stylesheet policy gate. Use `pnpm format` to format and `pnpm format:check` to check formatting. Git-ignored outputs, Next declarations, the lockfile and reference fixture tree are excluded; never format approved fixture bytes. Type safety remains the responsibility of `pnpm typecheck`.

The agent runs and reviews verification evidence. Routine test review does not require user approval; independent reference truth still follows the fixture approval policy.

**Fast per-edit:** affected Vitest unit tests and fixture tests; TypeScript build/lint in relevant package.

**Per milestone completion:** workspace lint, typecheck, relevant parser/geometry/fixture test suites, SVG and/or DXF independent checks as applicable, browser smoke tests, production build, final git diff checks and milestone report.

**Nightly/release:** full official Gerber corpus, differential reference renderers, property-based randomized geometry with recorded seeds, parser fuzzing, large-file/browser resource tests, multi-browser screenshots, representative CAD interoperability. Nightly failures affecting accuracy block release.

## Core suites

| Group | Required tests |
| --- | --- |
| Parser | grammar, format/units, zero suppression, modal state, malformed commands, complete consumption, source spans, no leaked state across files |
| Parser library portability | `pnpm pack`, independent consumer import, Node ESM, browser bundling, declaration files, package export map, dependency boundary |
| Multi-file import | drag-and-drop multiple sources, file picker fallback, repeated drops, one file per aligned layer, mixed mm/in, duplicate names, per-file errors |
| Layer management | layer visibility/reorder/opacity, combined bounds, no cross-layer Boolean operations, SVG groups, DXF layers, selected/per-layer exports |
| Interpreter | apertures, arcs, region mode, macros, polarity, transforms, step/repeat, source diagnostics |
| Geometry | exact bounds, area, contour closure, holes, winding, union/difference, overflow and error budgets |
| Properties | union(A,A)=A, subtract(A,A)=empty, area/distance under transforms, round-trip units, invariant topology |
| SVG | valid self-contained XML, mm/in physical dimensions, viewBox/axis policy, compound path holes, rasterisation |
| DXF | AC1027, `$INSUNITS`, document tables/handles, model space, ezdxf audit, re-import geometry, HATCH hole behaviour |
| Preview | viewport transform, zoom/pan, measurement scale, layer controls, worker cancel, warnings |
| Security | corrupt Gerber, unsafe metadata, ZIP bomb/decompression ratio, excessive repeats/macros, memory limits |
| Differential | compare interpretation against approved independent reference fixtures/renderers |
| Interoperability | independent CAD import for DXF; browsers/Inkscape for SVG; record app/version and results |

## Test oracle independence

Never generate a release-blocking expected file from the converter being tested. Reference fixtures must derive from independent mathematics/specification, external viewers and independent DXF/SVG builders. Store provenance and hashes. Read `docs/REFERENCE_FIXTURES.md` before approving or changing any golden.

## Objective checks

- Straight-coordinate error proposal: ≤0.001 mm for representable coordinates.
- Tessellated boundary error: ≤ configured value, initially 0.005 mm, where algorithm can meet it.
- Exactly matching expected contour/hole topology, with documented cases for approximate curves.
- Multi-layer alignment: each file retains its own units/modal state, with shared millimetre world coordinates; fiducials coincide within input resolution, no layer auto-recentering.
- Parser-only consumers can import and typecheck the packed library without web, geometry or DXF/SVG dependencies.
- Zero DXF auditor structural errors for claimed supported exports.
- No normal export when unsupported geometry-affecting commands would produce incomplete artwork.
- No unsanctioned reference baseline changes and no skipped tests represented as passed.
- Same source/settings produce semantically equivalent output, with deterministic output bytes where practical.

Tolerance thresholds are **design targets**, not measured results. Validate them on representative fixtures and record violations and resolution decisions.

## Reference fixture baseline change procedure

1. Log issue ID, failing fixture, tool versions and output comparison.
2. Identify whether production implementation or reference expectation is wrong.
3. Demonstrate corrected expectation through independent source and written mathematical/spec evidence.
4. Record independent reviewer approval (including agent review supported by independent evidence), update manifest and SHA-256.
5. Run full affected tests and record change in milestone ExecPlan/ADR.
6. Do not silently update snapshots or approve reference data inside the failing CI job.

## Example required commands once built

    pnpm lint
    pnpm typecheck
    pnpm test:unit
    pnpm test:parser-package
    pnpm test:layers
    pnpm test:geometry
    pnpm test:reference
    pnpm test:svg
    pnpm test:dxf
    pnpm test:e2e
    pnpm build
    pnpm milestone:verify M05

M01/M02 scripts for parser packaging, layers, SVG and DXF are implemented; precision geometry and browser evidence gates are implemented through M04. The configured Playwright dependency is not invoked by CI or the milestone CLI; necessary milestone browser checks have standing user authorisation and must use the in-app browser.

## Test evidence in reports

For each suite capture `PASS`, `FAIL`, `SKIPPED` or `NOT_IMPLEMENTED`, command, exit code, environment, tool version, fixture count and relevant artifact/log path. Git milestone completion must reject any failed or skipped **mandatory** check. Avoid exposing proprietary file contents in published CI logs.

## Optional local official-syntax audit

`pnpm exec tsx scripts/check-official-syntax.ts` checks the inventory hash of the ignored local Ucamco archive, then parses four selected official files and validates their source spans. Missing downloads fail explicitly. It does not redistribute official source bytes, run remote commands, infer geometry support or claim entire-corpus compliance. M02 unit/property tables and package gates do not require the ignored archive in CI.

## M04 browser evidence workflow

Run the production build and local server, then check interactions using the authorised in-app browser. Record observed outcomes, Worker/draw timings and reviewed JPEGs in `tests/e2e/browser-evidence.json`. `pnpm exec tsx scripts/check-browser-evidence.ts --fingerprint` computes the production-source fingerprint. `pnpm test:e2e` runs ten DOM/camera/Worker contracts and verifies that fingerprint, all required recorded checks and screenshot checksums. It validates evidence; it does not rerun the browser or establish independent geometry truth. Simulated drag/drop is tested through the actual DOM handlers; real multi-file picker, controls, downloads and Workers are checked in-app. No OS file drag or reduced-motion preference emulation is claimed. Reduced motion is checked through the absence of animation/transition rules and the base preference rule.

The agent may approve reference revisions after independent mathematics and unrelated-tool validation, recording named reviewer, date, provenance and checksums. Routine user confirmation is unnecessary under the standing instruction.

M06 `pnpm test:advanced` checks typed AST and advanced semantics plus all 22 independent SVG/raster references and 88 outline/HATCH/mm/in DXF audits/read-backs. Macro whitespace, variable/exposure errors, attribute scope/name collisions, repeat/block limits and approximation budgets have regression tests. `scripts/audit-official-advanced.ts` audits the locally hash-verified official archive without redistributing sources; accepted interpretation is not numerical approval. Source-specific gerbv disagreements remain quarantined and documented in the M06 reference packet.

M08 `pnpm test:hardening` adds 1000 parser, 300 analytical rectangle and 500 archive mutation properties, independent F042–F044 SVG/DXF area/topology/unit checks, five-run local 5 s median ceilings, tool image/source checksum/coverage verification and physical final Canvas samples. Actual Chromium/Firefox/Inkscape and OpenSCAD CLI sessions are recorded separately from replay validation; CI does not pretend to rerun those external applications. All numeric geometry and mandatory conformance gates remain required. `docs/COMPATIBILITY.md` records unavailable native GUI coverage and renderer limitations honestly.
