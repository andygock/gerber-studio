# Project progress

**Status:** M00_COMPLETED
**Active milestone:** M00
**Last completed milestone:** M00
**Current branch:** main
**Last verified tag:** milestone/M00
**Last updated:** 2026-10-11 (Australia/Sydney)

## Current objective

M00 is complete on `main` as one standalone milestone commit with the annotated `milestone/M00` tag. Andy approved F001–F006/A001 on 2026-10-11. Post-M00 tooling and desktop-shell maintenance is authorised separately; M01 requires a separate user instruction.

## Implemented and verified

- pnpm workspace, eligible pinned Next.js/React versions, strict TypeScript, Biome lint/format, Vitest, opt-in browser configuration and CI foundation checks.
- CSS Modules workspace shell and small global design tokens; no import/preview/conversion UI is claimed in M00.
- Framework-independent parser package public types, ESM/declarations and documentation; no parser runtime yet.
- Readonly generic BoardDocument/BoardLayer contracts and web-only File adapter; absolute millimetre alignment policy.
- Independent source reconstruction, mathematical SVG/DXF builders, second Decimal area calculations, schema/hash manifest verification and six ezdxf read-back references.
- Unrelated Tracespace renders and physical bounds for F001–F006, plus A001 mixed-unit two-layer alignment. All evidence is hashed and approved by Andy.
- Official Ucamco spec/PEG/test archive acquired locally and inventoried; downloads ignored pending redistribution rights assessment.
- Library audit and single-checkout milestone automation; disposable Git repositories test successful squash/tag, failed checks, draft approval, moved main, wrong branch, existing tag, sensitive changes, hooks and source mutation.

## Tests executed

Windows; Node 22.23.1, pnpm 12.3.4, TypeScript 5.9.3, Next 16.3.8, Vitest 5.0.3, Python 3.12.10, ezdxf 1.4.3, Git 2.55.0.windows.5.

| Command | Outcome |
| --- | --- |
| `pnpm install --frozen-lockfile` | PASS, exit 0; release-age policy preserved |
| `pnpm peers check` | PASS, zero dependency peer issues |
| `pnpm lint` / `pnpm check:styles` | PASS, zero errors/warnings |
| `pnpm typecheck` | PASS, strict workspace and tool types |
| `pnpm test:unit` | PASS, 13 tests in 2 files; real disposable Git flow tests |
| `pnpm build` | PASS, parser/shared declarations and statically rendered Next shell |
| `pnpm test:reference` | PASS, six reproducible analytical references, second area calculation, schema/hashes, A001 source identity/alignment |
| Hash-seed reproducibility | PASS, `check_analytical.py` in six fresh processes with PYTHONHASHSEED=0/1/2/42/123/random; approved bytes unchanged |
| `pnpm test:dxf` | PASS, six AC1027/mm references, zero auditor errors/fixes, reconstructed bounds/area/contours |
| `pnpm test:parser-package` / `pnpm test:layers` / `pnpm test:e2e` | NOT_IMPLEMENTED, each exits 2; no browser executed |
| `pnpm milestone:complete M00` | PASS after Andy’s approval; all six gates exit 0, source unchanged, one local squash commit and annotated tag created. Earlier refusal correctly enforced pending review. |
| Staged fixture bytes / final diff | PASS, all 54 registered hashes match Git index bytes; `git diff --cached --check` clean |

Local verification logs and source fingerprints: `artifacts/milestones/M00/`. CI is configured but no remote CI run is claimed. No remote execution/push/deployment or browser smoke testing performed.

## Fixture approval state

Six analytical seed sources and A001 now have independent renderer evidence. **F001-F006/A001 approved by Andy on 2026-10-11.** Review `docs/reference-fixtures/M00-REVIEW.md` and `tests/fixtures/reference/review-sheet.png`; the named review is recorded with a checksum in `tests/fixtures/reference/approval-m00.json`. Numerical expected geometry has not changed. Draft syntax now uses FS26 under Ucamco 2026.05; F003/F004 explicitly select G01.

## Surprises and limitations

- Tracespace v4 drops unknown commands, transforms and aperture blocks; missing M02 is accepted. It is development-only reference tooling. M01 should implement the documented lossless syntax API, then M02/M06 expand coverage.
- Published official EBNF identifies itself as 2022.02 and requires five decimal places; 2026.05 PDF requires six. Current PDF governs the seeds; record disagreement rather than treating stale PEG as truth.
- A draft coordinate migration initially touched header/aperture fields. Reconstruction/bounds checks caught the defect; inputs repaired and a migration regression test added.
- Python/ezdxf writes used Windows CRLF by default. Generation now explicitly freezes LF, matching Git attributes and CI byte hashes.
- Next's React lint plugins were incompatible with ESLint 10; compatible eligible ESLint 9 selected. pnpm 12 uses `allowBuilds`, explicitly configured for needed native tooling.
- First CLI guard compared abbreviated bootstrap SHA with full main SHA; recorded IDs are now resolved to full commits. One verification run detected source changes while reference evidence was being recorded; completion passed from a stable source tree.
- Final read-back exposed random ezdxf CLASS ordering. Explicit class registration now reproduces the approved bytes across Python hash seeds; no approved fixture changed.
- Browser acceptance, actual Gerber parsing, packed consumer compatibility, runtime aligned import, geometry, preview/export and CAD GUI interoperability remain their designated milestones.

## Next exact action

Stop after completed M00. To view the foundation shell, run `pnpm dev`. Await explicit authorisation before starting M01.

## Post-M00 maintenance — 2026-10-11

Andy requested Biome instead of ESLint/Prettier, a compact desktop-only interface, functional copy and separate commits for each change. These are maintenance commits on the existing `main` checkout, explicitly overriding the milestone squash workflow for this request. M00's tag and fixture approvals remain historical evidence; M01 has not started.

- Biome 2.5.15 replaces ESLint/Next/TypeScript lint plugins and provides lint, import organisation and formatting. No Prettier dependency existed. Source/config files are formatted; approved fixtures and generated outputs are excluded. The milestone path guard recognises `biome.json` with regression assertions. pnpm's seven-day policy remains enforced.
- Verification: frozen install, peer check, lint/styles, typecheck, build, reference reproducibility/hash checks and six independent DXF audits PASS. Unit/Git-flow verification PASS: 13 tests in 2 files. No browser test run or required for this maintenance; runtime parser/layer/e2e suites remain NOT_IMPLEMENTED. No blockers; next action: commit tooling separately, then update the desktop shell.
- Desktop layout: full-viewport 240 px sidebar and preview grid, 36 px header, 28 px status row, minimum 1200 × 640 CSS pixels, 13 px base typography and 4/8/12/16 px spacing. Mobile stacking, hero-sized headings, dotted background and decorative crosshair styling removed. Binding UI/UX requirements recorded in AGENTS, both styling/implementation-plan copies and future M04/M08 desktop acceptance tasks. Lint/styles and production build PASS; stylesheet/grid review completed by the agent, without browser automation. Next action: commit layout separately, then replace remaining promotional copy/markup.
- Copy cleanup: app content reduced to its name and one factual import/preview/export availability message. Taglines, promotional headings, milestone badge, decorative markup, redundant footer and empty panel scaffolding removed; metadata describes the workspace directly. With no operational data/controls implemented, the current shell has a compact header and status message; layer/preview panels will be added with real M01 functionality. Desktop minimum bounds and compact tokens remain. Verification PASS: lint/styles, typecheck, production build, static HTML content checks (functional h1/status present, removed promotional phrases absent) and final diff/whitespace review. All evidence reviewed by the agent; no browser run. Next action: commit copy cleanup separately, then stop; M01 remains unauthorised.
