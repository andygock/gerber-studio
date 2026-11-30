# Gerber Studio agent guide

## Before editing

- Check `git status --short --branch` and recent commits. Preserve unrelated changes and follow [CONTRIBUTING.md](CONTRIBUTING.md) for setup and verification.
- Use TypeScript, Next.js and pnpm. Use pnpm for all JavaScript dependency changes and keep the workspace's `minimumReleaseAge` policy enabled.
- Use Australian English and metric units. Keep comments that explain contracts, numerical assumptions, resource limits, or cancellation and stale-state behaviour. Update comments when those details change.

## Parser, geometry and import

- Read the [fixture register](docs/REFERENCE_FIXTURES.md) and [Gerber coverage matrix](docs/SPEC_COVERAGE.md) before changing parsing, geometry, rendering or export. Consult the [parser guide](docs/PARSER_LIBRARY.md) for parser work and the [import and layers guide](docs/IMPORT_AND_LAYERS.md) for import or viewer work.
- Keep `@gerber-studio/gerber-parser` independently installable and independent of the interpreter, geometry, web app and exporters. Verify its public package contract with `pnpm test:parser-package` when the boundary changes.
- Keep preview and exporters on the same immutable resolved geometry. Parse dropped Gerber files separately and preserve their alignment in shared board coordinates. Preserve source units, physical bounds, tolerances and hole topology. Report unsupported geometry-changing commands explicitly and distinguish syntax recognition from geometry support in the coverage matrix.
- Establish expected geometry before changing the implementation. Use independent mathematics or another tool, and record physical expectations, tolerances, provenance, reviewer, date and hashes. Change approved golden fixtures only after documented independent review and a manifest or checksum update.

## Web app

- Read the [styling requirements](docs/STYLING.md) and [UX design notes](docs/UX_DESIGN.md) before editing the UI. Use CSS Modules and shared tokens in `apps/web/app/globals.css`.
- Prioritise the preview and working controls. Use compact, information-dense panels, clear labels and familiar CAD interactions. Keep the active layer, selection and next action visible. Carry the current selection into tools and show parameters only when they apply. Avoid marketing copy, decorative cards, oversized headings, gratuitous animation and filler UI.
- Use the full viewport and preserve a 1200 × 640 CSS pixel minimum desktop workspace through overflow on smaller viewports. Keep panels independently scrollable and preserve keyboard access, contrast and reduced-motion support.
- Use the shared [Tooltip](apps/web/ui/Tooltip.tsx) for controls and give icon-only controls accessible names. Avoid native tooltips on controls. When changing shortcuts or command aliases, update the relevant menus, command picker, help and tooltips from the existing shared definitions.
- Use standard file inputs and dropped `File` objects for opening, and Blob downloads for saving. Keep `pnpm check:browser-apis` passing and preserve Firefox compatibility.

## Verification and Git

- Run the smallest checks that cover the affected behaviour. Add regression coverage for substantive bugs and correctness constraints. Skip product tests for documentation-only edits. Run browser checks only when requested, using the in-app browser unless the user specifies another method.
- Before an authorised commit, run `pnpm format` and `ruff format .` at the repository root. Review the full diff against `HEAD`, including staged changes. Report which checks ran and any material limits.
- Work in the current checkout with one writing agent at a time. Leave changes uncommitted unless the user requests a commit. Create branches, worktrees, tags or release names only on request. Require explicit approval for history rewrites, pushes and other remote operations.
