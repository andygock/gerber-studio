# Gerber Studio: implementation plan (Codex edition)

Planning extension, 17 October 2026: [stencil aperture modifications](STENCIL_MODIFICATIONS_PLAN.md) stages the remaining commercial-style flash/shape/recipe/package-rule/report workflows on top of existing M16 and library capabilities. Stages 1–3 are authorised on 17 October 2026 and existing milestone status is unchanged.

Status: **PLANNED**. Version 1.2, 11 October 2026. This is a specification, not a claim of implemented functionality.

Authorised extension, 15 October 2026: [M15](milestones/M15.md) adds native precision drawing, editable saved dimensions and rectangular/polar arrays, with separate feature commits. [Drawing guide](DRAWING.md) records physical material contracts and limitations. Gerber interpretation and original-source fidelity are unchanged.

Authorised extension, 14 October 2026: [M14](milestones/M14.md) adds local compressed project save/open through File menus and the existing drop zone. The versioned format preserves canonical artwork, historical sources, layer state, editable replacement operands, export settings and camera/measurements, excluding undo and disposable caches. No Gerber geometry or exporter conformance is expanded.

Authorised extension, 13 October 2026: [M13](milestones/M13.md) adds local vector PDF export from the shared resolved geometry, including main/layer-manager actions, actual-size and explicitly labelled fitted artwork/A4/A3 pages, colours/opaque black, outlines, margins and PDF ZIPs. The new PDF conversion has its own independently bounded 0.0001 mm cubic approximation; it does not expand Gerber interpretation or alter SVG/DXF guarantees. Original milestone estimates below remain historical planning figures.

Authorised follow-up, 14 October 2026: current canonical artwork now exports as Gerber; SVG imports into layer and replacement flows, and Gerber imports into replacement flows. Separate feature commits and scoped independent/native verification are recorded in docs/PROGRESS.md. Physical contracts and explicit limitations: [vector interchange](VECTOR_INTERCHANGE.md). This does not broaden Gerber interpretation support or promise original-command/metadata round trips.

## 1. Purpose and success criteria

Build a local-first web application that imports Gerber artwork, interprets it correctly, provides an interactive multi-layer browser preview, and exports accurate, standards-conforming **DXF** and **SVG**. Deliver the Gerber parser additionally as a **reusable, independently consumable TypeScript library**, without any dependency on the web application, viewer or exporters. Prioritise geometry equivalence, predictable interoperability, explicit diagnostics and measurable test evidence over feature-count claims.

Required user journey: open the web app; **drag and drop several Gerber files at once (or select them through a file picker)**, each becoming a separate aligned layer, or drop a ZIP package; inspect layers, coordinates, dimensions and parsing warnings; choose SVG artwork/outline or DXF outline/HATCH settings; export the result; reopen it in independent SVG/DXF software with matching physical dimensions and topology.

Acceptance at release: supported inputs have no silently discarded geometry; DXF validates structurally and geometrically; SVG retains correct physical dimensions and internal holes; preview is derived from the same canonical geometry; representative real-world files and the authoritative fixture suite pass; the compatibility matrix reports implemented and unimplemented Gerber features precisely.

## 2. Standards and scope

- Gerber interpretation: Ucamco *Gerber Layer Format Specification*, revision **2026.05**. Acquire current official test package and PEG grammar. Source: https://www.ucamco.com/en/guest/downloads/gerber-format
- Initial DXF output: AutoCAD **R2013 / AC1027**, 2D model space, layer tables, unique handles, appropriate entity ownership, `$INSUNITS` (4 = millimetres; 1 = inches). Implement outline mode with closed boundaries first and HATCH with holes second. Preserve CIRCLE/ARC where exact and otherwise use LWPOLYLINE with error-bounded arcs/polygons. DXF represents numbers in drawing units, so header units alone are insufficient: coordinates must be scaled.
- SVG: self-contained SVG 2-compatible XML, millimetre `width`/`height`, correct viewBox, documented orientation, compound paths and fill rule, optional layer groups/metadata, artwork and manufacturing-outline modes. An SVG stroke is not necessarily a suitable manufacturing outline: export resolved contours.
- Excellon, Gerber Job and additional formats are *future scopes*. A ZIP can contain Gerber files in v1; unsupported file types must be diagnosed, not misread as Gerber.
- Explicitly define whether the export represents artwork outlines or board cut profiles. Copper artwork contours are not automatically safe machine toolpaths. Tool radius compensation and G-code are out of scope.

## 3. Non-negotiable architectural constraints

1. Deliver `@gerber-studio/gerber-parser` as a **standalone, versionable library**: tokenisation and syntax parsing must depend on neither the interpreter/geometry nor React, Next.js, Node-only APIs, preview or exporters. Consumers can install/import and use it without the web app. The interpreter depends on the parser, never vice versa.
2. Web preview, SVG and DXF consume the **same immutable resolved geometry**. Never convert Gerber to SVG and then SVG to DXF; never derive export geometry from Canvas pixels.
3. Keep a typed, loss-aware command/semantic model for source diagnostics, position, file attributes and unsupported-feature reporting.
4. Parse numeric coordinate grammar correctly before unit conversion. Internal geometry is in millimetres; choose a documented integer-scaled representation for clipping and a conversion/overflow policy. Preserve exact analytical primitives until boolean operations require tessellation.
5. Apply Gerber dark/clear polarity in exact drawing order, plus aperture swept strokes, custom apertures, regions, transforms, blocks, step-and-repeat and image polarity. Include deterministic clipping extent policy for negative images.
6. Never claim feature support on parsing alone. Track **parse / interpretation / preview / SVG / DXF / reference fixture / tests** separately.
7. Unknown geometry-affecting commands or unrecoverable geometry errors prevent normal export. Provide explicit diagnostic and optional opt-in partial-export mode only after safety is reviewed.
8. Run heavy operations in Web Workers; provide cancellation, progress and resource limits. Do not upload PCB designs by default.
9. Deterministic output for identical inputs/settings, modulo explicitly documented non-semantic metadata. Prevent spurious Git golden updates.
10. From M01, support **multi-file Gerber drag-and-drop** and represent each file as an independent layer in a shared physical coordinate system; retain per-file parse errors and visibility/ordering state. Implement robust archive/batch workflows in M07.
11. Single Git working directory and **one active modifying Codex session**. **No Git worktrees** and no parallel editing agents.

## 4. Stack and layout

**UI/UX Design Requirements:** Follow the binding requirements in `docs/STYLING.md` and `AGENTS.md`. Build a serious desktop-only tool, minimum 1200 × 640 CSS pixels, with compact data-dense operational panels and efficient use of the full viewport. Every element must improve usability, readability, accessibility or efficiency. No mobile layouts, marketing copy, taglines, hero sections, decorative cards/gradients, excessive whitespace, exaggerated typography, gratuitous animations or invented features/data/placeholder sections. Use concise meaningful labels and established interaction patterns. Remove anything without practical value. The agent runs and reviews tests without a routine user-review stop; independent fixture approval remains separate.

**Code tooling:** Biome provides linting, import organisation and formatting; strict TypeScript provides type checks.

**Frontend styling policy:** CSS Modules for all components, pages and layouts, with shared design tokens declared as CSS custom properties in `apps/web/app/globals.css`. No Tailwind, utility-CSS framework or CSS-in-JS. See `docs/STYLING.md`.

- Next.js, strict TypeScript, pnpm workspaces, CSS Modules exclusively for component/page styling, with shared CSS custom properties for design tokens. No Tailwind CSS or utility-class framework.
- Vitest for unit and integration, fast-check for properties, Playwright for browser and screenshot checks.
- Evaluate Tracespace and/or Gerbv as independent parsing/rendering aids, not unverified specifications. Evaluate Clipper2 WASM for robust clipping, offsetting, union and difference. Evaluate DXF generation library; maintain ezdxf as **independent Python test reader/auditor**, never trust an exporter to validate itself.
- Canvas 2D preview initially; WebGL only when profiling justifies it. Web Workers for interpreter/geometry. Use browser File/Blob APIs in the **web import adapter**, never in the core parser public API.

Planned directories (create incrementally):

    AGENTS.md
    README.md
    docs/PLANS.md
    docs/IMPLEMENTATION_PLAN.md
    docs/PROGRESS.md
    docs/SPEC_COVERAGE.md
    docs/TESTING.md
    docs/REFERENCE_FIXTURES.md
    docs/PARSER_LIBRARY.md
    docs/IMPORT_AND_LAYERS.md
    docs/milestones/M00.md ... M09.md
    docs/decisions/ADR-*.md
    apps/web/{app,components,workers,stores}
    packages/{gerber-parser,gerber-interpreter,geometry,renderer,exporter-svg,exporter-dxf,shared}
    examples/parser-consumer/
    scripts/{milestone.ts,verify-milestone.ts,generate-reference-fixtures.*,validate-dxf.py}
    tests/{fixtures,integration,geometry,visual,compatibility,performance,e2e}
    .github/workflows/{ci.yml,nightly.yml}

The bootstrap files in this package are **planning artefacts**; the application packages and scripts above must be implemented during milestones, not assumed to exist yet.

## 5. Geometry and conversion design

### Reusable Gerber parser library

`packages/gerber-parser` is a public-facing library boundary, not a private implementation detail. Follow `docs/PARSER_LIBRARY.md` for the package entrypoints, typed AST/command model, diagnostics, tests, semantic versioning and standalone consumer example. The parser must work independently in browser and Node environments; return syntax and command data, not rendered polygons or DXF/SVG. Depend on the parser from `packages/gerber-interpreter` through the package interface, not by importing private source files. The parser should retain unknown commands and report precise errors rather than silently discarding instructions. Evaluate adopted libraries behind a stable wrapper and assess licensing before promising external distribution.

### Gerber interpretation

Implement formal token handling; format/zero suppression; modal coordinates; units; D01/D02/D03; G01/G02/G03; G36/G37; flashes; AD primitive apertures; AM aperture macros (numeric expressions, variable assignment and exposure); LP; AB aperture blocks; SR step and repeat; LM/LR/LS transformations; file/object/aperture attributes; end-of-file; illegal or legacy instructions with precise diagnostics. Test single- and multi-quadrant arcs, arc I/J offsets, omitted coordinates, aperture selection, negative coordinates, region closure and malformed input.

Parser library selection is a **M00 decision gate**, not predetermined. Audit each candidate against the official PEG and representative fixtures; document licence, maintenance and browser/WASM viability. Prefer adopting a reliable parser and extending its limitations over recreating syntax unnecessarily, but do not force a weak dependency if it cannot support the target coverage.

### Geometry IR

Define an immutable `GeometryDocument` with units, source info, diagnostics, bounding boxes, layers and ordered geometry operations. Resolved geometry exposes typed line, circular-arc, circle, closed contour, filled region with nested holes, and optional preserved primitives; exact source attributes remain addressable. Avoid retaining a single flat polygon-only representation if it would destroy arcs in simple un-clipped shapes.

Mandatory invariants: closed contour validity; correct hole parity; no accidental duplicate cut boundaries; consistent winding; correct polarity subtraction; transform equivalence; no silent coordinate rounding; stable layer positions. Overflow of scaled integers, degenerate arcs and non-manifold operations are diagnosed.

Establish a configurable tessellation tolerance, initially **0.005 mm**, and verify achieved maximum boundary deviation against independent analytical expected results. For exact unmodified circles/arcs, keep exact CAD/SVG representations.

### SVG output

Modes: `artwork` (filled, layer-coloured shapes, compound paths and holes) and `outlines` (actual closed physical boundaries with no tool compensation). Options: multi-layer grouped SVG vs individual layer files; transparent/opaque background; layer colours/visibility; viewport margin; explicit dimensions in mm/in; provenance metadata. Use a consistent defined Y-axis orientation and transformation with tests. Avoid SVG-only filters, external CSS, remote fonts and raster substitutes for vector features. SVG sanitisation matters if preserving Gerber attributes into XML.

### DXF output

Modes: `outlines` (closed LWPOLYLINE boundaries with bulge for intact circular arcs, separate CIRCLE/ARC where appropriate), `filled` (HATCH with exterior and island boundaries) and later `editable-primitives` (only when faithful to actual artwork). Keep layer names stable, names valid, unique handles, HEADER/TABLES/BLOCKS/ENTITIES/OBJECTS as required by chosen DXF variant, model-space ownership, correct coordinates/unit scaling, correct ARC angle orientation, and no non-standard entities by default. Offer mm/in and R2013 initially; additional DXF releases only after independent tests. For nested clear regions verify HATCH islands in real CAD importers. Do not equate structurally valid DXF with geometry-correct DXF.

### Multi-file import and layer model

From M01, drop multiple `.gbr`/common Gerber extensions onto a **single visible drop zone**, or select files using an accessible multi-select file picker. Each accepted Gerber source becomes its own named layer and is parsed independently; all layers share board/model coordinates after correct unit conversion. Never automatically centre, normalise, shift or rescale each file independently. Keep source filename, source units, X2 metadata, warnings and identity, even for duplicate filenames; derive default colour and order heuristically, with explicit user override. Empty/broken/unsupported files must be diagnosed per file, not silently discarded. Preview should compose layers visually but not boolean-union artwork across distinct layers. See `docs/IMPORT_AND_LAYERS.md`. M07 extends the importer with secure ZIP dropping/extraction, batch exports and advanced layer metadata.

### Preview

Main workspace: multi-file upload/ZIP; layer list and colour/visibility/opacity; pan, fit, zoom, reset; physical coordinate crosshair; selection/inspect; measurement tool; outline vs filled overlay; parsing/errors panel; export presets; cancellation and progress. Canvas renderer uses resolved immutable geometry and separate world↔screen transforms. Virtualise large artwork; spatial index for picking; Web Worker isolation and deterministic geometry IDs.

## 6. Milestones and gates

**M00, foundation + independent reference fixture pipeline (2–4 working days).** Bootstrap monorepo, strict lint/typecheck/build, Vitest/Playwright and Python ezdxf audit environment. Audit parser and clipping libraries. Create package boundaries, portable parser library entrypoint/types/documentation scaffold, and a separate multi-file import/layer contract. Implement proposed progress/milestone CLI contract and project docs. **Before building the converter**, generate and approve initial analytically specified fixture set in §7 and `docs/REFERENCE_FIXTURES.md`; acquire official Ucamco corpus separately. Gate: reproducible build, test runner, independently checkable golden manifest and zero baseline errors. Commit `chore(m00): initialise project and trusted fixture workflow`.

**M01, end-to-end vertical slice (5–8 days).** Implement a usable standalone parser library for the supported basic Gerber subset; consume its exported API from the interpreter. **Drag-and-drop multiple Gerber files**, support a `multiple` file input fallback, create one aligned preview layer per accepted source and independently diagnose errors. Interpret coordinates/linear moves/flashes/circular apertures, canonical geometry, basic multi-layer Canvas preview, SVG artwork and DXF outline. First fixtures include circle flash, rectangular flash and swept circular line; region fixtures become mandatory in M03. Gate: independent dimensions, bounds, areas and holes correct on applicable fixtures; bad commands block export; two simultaneous dropped files become correctly aligned and individually controllable layers; parser works from an external consumer example. Commit `feat(m01): basic Gerber preview and DXF SVG conversion`.

**M02, parser correctness and reusable package contract (5–8 days).** Coordinate formats, zero suppression, units, modal state, aperture primitives, interpolations, error handling and structured diagnostics. Finalise documented typed package exports, browser/Node builds, declaration files, isolated dependency graph, packaging smoke tests and an independently runnable consumer example. Expand fixtures for every numeric grammar/state transition. Gate: official syntax subset tests and independently specified parse-state expectations pass. Commit `feat(m02): core Gerber syntax and interpreter`.

**M03, precision geometry (7–12 days).** Swept strokes, G02/G03 arcs and quadrant modes, filled regions, dark/clear polarity, boolean unions/difference, nested holes, degenerate handling, precision strategy. **Build analytical reference fixtures first**: disk-minus-disk, annulus, arcs, offset swept stroke, overlapping polygons. Gate: required geometry/topology suites pass; configured approximation tolerance verified. Commit `feat(m03): resolved precision geometry and polarity`.

**M04, SVG + production web preview (4–6 days).** Complete SVG artwork and contour modes; grouped/layered output; unit/viewBox fidelity; Canvas viewer zoom/pan/layer/measurement/diagnostics; worker processing. Harden multi-file drop UX: hover/overlay feedback, keyboard-accessible picker, duplicate names, rejection/progress indicators, re-ordering, per-layer colour/opacity/visibility and mixed-unit alignment. Gate: independent SVG parsing/rasterisation, physical dimensions, visual baselines, interaction tests and consistency with geometry. Commit `feat(m04): production SVG and interactive viewer`.

**M05, DXF R2013 exporter (7–12 days).** Document structure, handles/layers/units, exact ARC/CIRCLE and LWPOLYLINE boundaries, curved segments/bulges, HATCH with island boundaries, mm/in options and export diagnostics. **Create trusted DXF reference documents independently via ezdxf**, audit and compare with analytical geometry. Gate: ezdxf `audit()` clean, geometric re-import comparisons, representative independent CAD checks. Commit `feat(m05): DXF R2013 export with geometric validation`.

**M06, advanced Gerber (10–20 days).** Aperture macros, blocks, transforms, step/repeat, attributes, polarity combinations and specified compatibility exceptions. Each complex feature starts with its own analytical or independently rendered golden fixture and provenance. Gate: official corpus cases applicable to supported features and independent cross-renderer tests pass; coverage register updated. Commit `feat(m06): advanced Gerber coverage`.

**M07, advanced multi-layer and ZIP workflow (5–8 days).** Extend M01 multi-file drag-and-drop with secure ZIP input/extraction, X2/filename-assisted layer classification, override/reorder controls, independent/combined SVG/DXF exports, batch ZIPs, cancellation and limits. Multi-file preview itself is already mandatory in M01; do not defer it to M07. Gate: fixture packages with mixed file types, same physical origins, repeated names, corrupt ZIP, cancellation and batch output consistency. Commit `feat(m07): multilayer preview and batch export`.

**M08, interoperability + hardening (10–20 days).** Differential checking vs independent Gerber reference renderers; DXF in LibreCAD/QCAD/FreeCAD/AutoCAD as available; SVG in Chromium/Firefox/Inkscape; property-based and fuzz tests; performance profiles and security/resource cases. Review reference fixture quality; enforce release thresholds. Gate: no critical open geometry defects; required suite passes; known exceptions documented. Commit `test(m08): interoperability and regression hardening`.

**M09, release (3–5 days).** Versioned docs, sample packages, deployment behind NGINX, error policy, accessibility/performance check, licences and security, production CI; tag release. Gate: clean build, compatibility statement, README, deployment guide and full acceptance run. Commit `chore(m09): prepare verified initial release`.

These are planning estimates, not fixed schedules. Re-scope milestones if evidence requires it, documenting scope changes and keeping the release criteria intact.

## 7. Known-good fixture creation is a first-class deliverable

See `docs/REFERENCE_FIXTURES.md`. The test suite must not merely snapshot outputs from the application under test.

**Three independent truth sources:**

A. **Analytical fixtures.** Derive expected bounds, area, hole count, winding and arc data with written mathematical calculations. Generate Gerber input from independent fixture scripts/templates that **do not import production parser/geometry/export packages**. Example: circular flash diameter 2 mm at (5,4) has bounds (4,3)-(6,5), area π mm² and zero holes. A horizontal draw from (1,1) to (3,1) using a diameter-1 mm circular aperture has bounds (0.5,0.5)-(3.5,1.5) and area (2×1 + π×0.5²) mm².

B. **Reference renderer fixtures.** Use official Ucamco fixture files and at least one independent Gerber reference tool, ideally two (for instance Gerbv and Ucamco viewer where practical). Record tool versions/settings and rendered images; manually inspect ambiguous macro, image polarity and aperture block cases. Official corpus is important input coverage but not automatically an oracle for each expected output geometry.

C. **Reference CAD/SVG fixtures.** Independently create expected SVG with analytical paths and reference DXF using ezdxf *without reading application output*. Audit reference DXF, open in a second CAD tool and verify dimensions. Use these references to check exporter interpretation; don't require byte-for-byte match between two standards-conforming serializers.

Golden fixture pipeline:

1. Write a fixture specification first: feature, source-spec section, source type, physical units, analytical expected geometry, tolerances, review requirement.
2. Generate input Gerber from a **separate scripts/reference** implementation or curate the official corpus. Freeze source SHA-256 and licence/provenance details.
3. Derive analytical expected fields without calling production geometry packages.
4. Render input with independent reference renderer(s); capture version, settings and orientation. Check expected visual layout and geometry.
5. For SVG/DXF exports create analytically constructed standalone references where applicable; inspect independently.
6. Record explicit approval (`approved` vs `draft`), reviewer, checked date, SHA-256 of reference files, and known renderer disagreements. Initial analytically checked seed fixtures in this planning kit are **draft until cross-checked**.
7. Only `approved` fixtures may serve as release-blocking truth; drafts can be exploratory tests.
8. When reference outputs change, require documented rationale, reviewer approval and updated checksums. Never regenerate a golden directly from the converter and accept it automatically.

Minimum fixture families: **independent parser-only fixtures**, **multi-file alignment with mixed mm/in input, duplicated filenames and combined layer bounds**, **drop-zone/browser import flows**; unit/coordinate formats; circular/rectangular/obround/polygon flashes; axial/diagonal strokes; G02/G03 quadrant arcs; regions and holes; dark/clear order; image polarity/finite bounds; aperture macros with variables and exposure; AB, SR, mirroring, rotation and scaling; combined transformations; X2/X3 attributes; malformed commands; extreme bounds/precision; ZIP/multi-layer.

A fixture is not trusted because its SVG looks right: release gates compare **physical properties + topology + independent render + DXF re-import**. Include a permanent fixture manifest and versioned expected geometry rather than only PNG screenshots.

## 8. Test strategy and quality gates

Follow `docs/TESTING.md`. Required groups: parser **standalone consumer/packaging compatibility**, multi-file alignment and drag-and-drop UX, interpreter, geometry invariants, property-based, SVG structure/dimensions/rasterisation, DXF ezdxf auditor and reconstructed geometry, Playwright interaction, CAD/manual interoperability, malformed input/security, performance/stress. Validate mixed units and orientation in all paths.

Candidate thresholds (adjust only with written rationale): straight coordinate error ≤0.001 mm for representable cases; curve polygonisation boundary deviation ≤ configured tolerance (default 0.005 mm); exact topology/hole count for supported geometries; no missing artwork; zero structural DXF auditor errors; no unreported unsupported geometry affecting conversion; no required golden fixture failures. Differences in RGB screenshot anti-aliasing are not adequate proof of dimensional accuracy. Establish hardware-specific timing budgets after benchmarks, not before profiling.

Reference tests and regression checks must run in CI. E2E and differential suites may have tiered frequencies, but **all applicable gates are mandatory before M08/M09**. Distinguish `PASS`, `FAIL`, `SKIPPED` and `NOT_IMPLEMENTED`; no reporting skipped work as passed.

Suggested scripts once implemented: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:geometry`, `pnpm test:reference`, `pnpm test:svg`, `pnpm test:dxf`, `pnpm test:e2e`, `pnpm build`, `pnpm milestone:verify Mxx`. Do not call scripts before their milestone creates them.

## 9. Codex operating model: one directory, no worktrees

**Repository state on session start:** read `AGENTS.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/PROGRESS.md`, `docs/PLANS.md`, active `docs/milestones/Mxx.md`, `docs/SPEC_COVERAGE.md`, `docs/REFERENCE_FIXTURES.md` if touching geometry/exports, then `git status --short --branch` and the last commits. Resume exactly the active milestone unless the plan says otherwise.

- One active Codex session with write access at a time. **Do not use Git worktrees**, agent sub-worktrees, parallel branches or concurrent automated writers.
- Always edit and commit directly on `master` in the same working directory. Do not create or switch branches. If another branch is checked out, stop and report it rather than switching automatically. Andy's instruction of 2026-10-12 supersedes historical branch/integration instructions throughout the docs.
- Keep `docs/milestones/Mxx.md` as the **living ExecPlan** and `docs/PROGRESS.md` as the concise handover summary. Each ExecPlan includes purpose, exact files/tasks, progress checkboxes, test evidence, surprises, decision log, residual risks and next executable action.
- Work fixture-first for geometry changes: prepare independent expected facts and approval state before writing the production code, then implement and verify. Per Andy's 2026-10-11 instruction, Codex may approve fixtures after independent mathematical and unrelated-tool checks, recording evidence, reviewer, date and hashes without asking for routine approval. Production output must never establish reference truth.
- Save checkpoint commits directly on **`master`** as needed. These are allowed to be incomplete and may fail tests, but the progress report must say so.
- A completion command reruns mandatory checks, validates notes, stages only project paths, creates a final checkpoint on `master` while preserving every separate buildable checkpoint, and creates an annotated tag `milestone/Mxx`. It must not create or switch branches or perform an integration merge. Never push by default.
- If verification fails, stop completion, keep changes and failure details on `master`. Never force checkout, reset, rebase or force-push to make automation pass. If repository state changes unexpectedly, abort and record the blocker.
- Milestone helpers enforce the `master`-only policy. Disposable repository tests cover start/checkpoint/verification/completion and completed-milestone follow-ups without branch creation/switching or integration merges. Existing baseMain metadata remains compatible as a starting-commit ancestry check; historical integrationBranch settings are ignored.
- After each session, record tests that ran, tests not run, exact failures, modified modules, fixture status and first next action. An agent restart must not require conversation history.

### Local milestone commands

All helpers require `master` and refuse other branches or detached HEAD without switching. Start records the starting commit and updates reports; checkpoints and completion commit directly on `master`. Verification refuses source or HEAD changes during checks. Completed-milestone follow-ups use `pnpm exec tsx scripts/verify-milestone-follow-up.ts Mxx` and preserve existing tags.

    pnpm milestone:start M03
    pnpm milestone:checkpoint M03
    pnpm milestone:verify M03
    pnpm milestone:complete M03

`milestone:complete` must ensure the current branch is `master`, manifests and tests are green, no unexpected untracked files are accidentally staged, the verified checkpoint has not moved unexpectedly and no previous tag exists. If any step fails, print a resumable error and leave work recoverable. No branch creation/switching, integration merge, auto-push, worktree or destructive Git commands.

## 10. Release definition of done

1. Every completed milestone has a tested preserved checkpoint history, annotated tag and report; no misleading green reports.
2. Preview, SVG and DXF match the canonical **approved** analytical and independent reference fixtures for all claimed supported features.
3. Unsupported impactful Gerber instructions are diagnosed and normal exports halted.
4. SVG has correct physical bounds and fill topology, with no hidden raster artwork.
5. DXF R2013 has correct scale/entities/layers/holes, passes independent audit and representative CAD interoperability checks.
6. Multi-file Gerber drag-and-drop works from the first usable vertical slice; aligned layers, secure ZIP import and batch workflow function without cross-layer offsets or silent data loss.
7. The independently imported `@gerber-studio/gerber-parser` package works in Node and browser, exports typed AST/diagnostics and remains free of app/geometry/export dependencies.
8. Security, memory, performance and cancellation limitations are documented and tested.
9. `docs/SPEC_COVERAGE.md` reports actual parse/interpret/render/export/test status, without overstating coverage.
10. Production deployment and reproducible build documented.

## 11. Source references

- Ucamco specification/grammar/test files: https://www.ucamco.com/en/guest/downloads/gerber-format
- OpenAI Codex ExecPlan approach: https://developers.openai.com/cookbook/articles/codex_exec_plans
- OpenAI Codex workflow examples: https://github.com/openai/openai-cookbook/blob/main/examples/codex/iterating-development-workflows-with-codex.md
- ezdxf units: https://ezdxf.readthedocs.io/en/stable/concepts/units.html
- ezdxf HATCH: https://ezdxf.readthedocs.io/en/stable/dxfentities/hatch.html
- ezdxf LWPOLYLINE: https://ezdxf.readthedocs.io/en/stable/dxfentities/lwpolyline.html
