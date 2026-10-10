# Gerber Studio agent rules

## Mission

Implement the project in `docs/IMPLEMENTATION_PLAN.md` one verified milestone at a time. Focus on Gerber geometry correctness, SVG/DXF conformance, preview consistency, independent reference fixtures and resumable progress.

## Starting a session

1. Read `docs/PROGRESS.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/PLANS.md`, the active `docs/milestones/Mxx.md` and `docs/SPEC_COVERAGE.md`.
2. Read `docs/REFERENCE_FIXTURES.md` before touching parser, geometry, rendering or exporters.
3. Inspect `git status --short --branch`, recent commits and milestone tags. Never overwrite unrelated changes.
4. Resume the active milestone. Use the milestone file as a living ExecPlan.

## Execution

- **Styling is CSS Modules only**, using shared CSS custom properties from a small base `globals.css`. No Tailwind CSS, `@tailwind`, utility-class frameworks or CSS-in-JS. Read `docs/STYLING.md` before editing frontend UI.

- Use TypeScript, pnpm and Next.js. Maintain `@gerber-studio/gerber-parser` as a **standalone reusable package** independent of the interpreter, geometry, web app and exporters. Read `docs/PARSER_LIBRARY.md` when changing parser code.
- Work in **one Git working directory** with **one writing agent at a time**. **Do not create or use Git worktrees**.
- Use a normal `milestone/Mxx` branch. Intermediate checkpoints are permitted on that branch only.
- For geometry changes, **design and independently validate the reference fixture first**, record mathematical expectations and provenance, then implement against it.
- Never use the converter under development to establish or auto-approve its own reference truth.
- Shared immutable resolved geometry powers preview, SVG and DXF. From M01, multiple dropped Gerber files must become separately parsed, physically aligned preview layers. Read `docs/IMPORT_AND_LAYERS.md` for any import/viewer changes.
- Unsupported geometry-changing Gerber commands must produce explicit failure, not incorrect success.
- Keep source units, physical bounds, tolerances and hole topology correct. Avoid silent approximation.
- Add tests for new behaviour and regressions; run focused suites during development. Verify parser package standalone installation/import plus multi-file drag/drop and alignment milestones. Never approve self-generated fixture truths.
- Do not alter approved golden fixtures without a documented independent review and manifest/checksum update.

## Handover

- Update `docs/PROGRESS.md` and the current milestone report at each stopping point.
- Record commands executed, pass/fail/skipped outcomes, blockers, surprises and precise next action.
- Keep the Gerber coverage matrix honest: syntax recognition is not geometry support.
- Do not claim completion if any mandatory check failed or did not run.

## Milestone completion and Git safety

- Complete via `pnpm milestone:complete Mxx` once the script exists; for M00 follow documented bootstrap instructions.
- Verification, report update and scoped staging must precede completion.
- Squash the completed milestone branch onto `main` into **one standalone milestone commit**, then create an annotated `milestone/Mxx` tag.
- Stop safely on conflicts, dirty unrelated changes or failed checks. Never force reset/checkout, amend published commits, bypass hooks, force push or push remotely without explicit approval.
- Keep milestone changes in scope. Never use parallel coding agents on the same checkout.
