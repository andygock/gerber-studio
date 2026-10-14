# Gerber Studio agent rules

## Mission

Implement the project in `docs/IMPLEMENTATION_PLAN.md` one verified milestone at a time. Focus on Gerber geometry correctness, SVG/DXF conformance, preview consistency, independent reference fixtures and resumable progress.

## Code quality and comments

- Every code edit must leave the changed code well commented. Review the affected functions, interfaces and complex branches before handing over or committing.
- Explain purpose, contracts and non-obvious decisions: units and coordinate frames, geometry/topology invariants, numerical tolerances, validation and resource limits, cancellation/stale-state handling, and architectural boundaries.
- Use concise documentation comments for exported interfaces and functions when their assumptions or usage are not clear from their names and types. Place implementation comments beside the reasoning they explain.
- Document intentional limitations and the independent evidence behind correctness-sensitive algorithms. Keep comments accurate when behaviour changes.
- Do not add comments that merely repeat obvious statements or narrate each line. Well-commented code means useful context, not a comment quota.
- Prefer `//` comments in JavaScript and TypeScript. Use the syntax required by other files (`#` in Python and `/* ... */` in CSS); use JSDoc only when documentation tooling requires it, while preserving accurate existing comments.
- Add comments as extra lines and preserve existing blank lines and visual separation. Never replace a blank line with a comment.
- Preserve accurate existing comments. If a comment becomes obsolete and must be removed or substantially rewritten, explain the reason in the handover.
- Apply the same judgement to application code, workspace packages, Workers, scripts, tests and CSS Modules. Comments must help a future maintainer understand why the implementation exists and how to change it safely.

## Starting a session

1. Read `docs/PROGRESS.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/PLANS.md`, the active `docs/milestones/Mxx.md` and `docs/SPEC_COVERAGE.md`.
2. Read `docs/REFERENCE_FIXTURES.md` before touching parser, geometry, rendering or exporters.
3. Inspect `git status --short --branch`, recent commits and milestone tags. Never overwrite unrelated changes.
4. Resume the active milestone. Use the milestone file as a living ExecPlan.

## Execution

- **Styling is CSS Modules only**, using shared CSS custom properties from a small base `globals.css`. No Tailwind CSS, `@tailwind`, utility-class frameworks or CSS-in-JS. Read `docs/STYLING.md` before editing frontend UI.

- Use TypeScript, pnpm and Next.js. Maintain `@gerber-studio/gerber-parser` as a **standalone reusable package** independent of the interpreter, geometry, web app and exporters. Read `docs/PARSER_LIBRARY.md` when changing parser code.
- Before every commit, run `pnpm format` from the repository root, covering the application, all workspace packages and sub-libraries, examples, scripts and tests. Format all project Python files with `ruff format .` as well. Verify both formatters pass before staging and committing; do not omit sub-libraries or Python files.
- Work in **one Git working directory** with **one writing agent at a time**. **Do not create or use Git worktrees**.
- Always work and save checkpoint commits directly on `master`. Do not create or switch branches for milestones, follow-ups or other edits. If the checkout is on another branch, stop and report it rather than switching automatically. This policy supersedes historical milestone branch/integration instructions in the docs.
- For geometry changes, **design and independently validate the reference fixture first**, record mathematical expectations and provenance, then implement against it.
- Never use the converter under development to establish reference truth. The agent may approve fixtures after independent mathematics and unrelated tools validate them; record the reviewer, evidence, date and hashes without requesting routine user approval.
- Shared immutable resolved geometry powers preview, SVG and DXF. From M01, multiple dropped Gerber files must become separately parsed, physically aligned preview layers. Read `docs/IMPORT_AND_LAYERS.md` for any import/viewer changes.
- Unsupported geometry-changing Gerber commands must produce explicit failure, not incorrect success.
- Keep source units, physical bounds, tolerances and hole topology correct. Avoid silent approximation.
- Add meaningful tests for new behaviour and regressions when they need verification; follow the focused testing policy below. Verify parser package standalone installation/import plus multi-file drag/drop and alignment at their relevant milestones or when changes affect those contracts. Fixture approval must rely on independent evidence, never production-generated expectations.
- Do not alter approved golden fixtures without a documented independent review and manifest/checksum update.
- Andy's standing authorisation of 2026-10-11 permits the agent to run and review necessary local milestone interaction/screenshot checks using the in-app browser without asking again. Independently evidenced fixture approval is also delegated to the agent; record decisions and evidence.

## Handover

- Update `docs/PROGRESS.md` and the current milestone report at each stopping point.
- Record commands executed, pass/fail/skipped outcomes, blockers, surprises and precise next action.
- Keep the Gerber coverage matrix honest: syntax recognition is not geometry support.
- Do not claim completion if any mandatory check failed or did not run.

## Milestone completion and Git safety

- Use the milestone helpers on `master` only. They must refuse other branches or detached HEAD and must never create/switch branches or perform an integration merge. Completed-milestone follow-up verification also runs directly on `master` without moving existing tags.
- Verification, report update and scoped staging must precede completion.
- Preserve every separate buildable checkpoint directly on `master`; never squash or rewrite prior commits. After successful milestone verification, create an annotated `milestone/Mxx` tag without branch switching or an integration merge.
- Stop safely on conflicts, dirty unrelated changes or failed checks. Never force reset/checkout, amend published commits, bypass hooks, force push or push remotely without explicit approval.
- Keep milestone changes in scope. Never use parallel coding agents on the same checkout.
- Commit each feature separately as soon as it is complete and its relevant checks pass. Keep each feature commit coherent and buildable; do not bundle unrelated features into one commit or defer them all to a final batch. Include the feature's necessary tests and documentation in its commit.

## UI/UX Design Requirements

Avoid the generic, AI-generated aesthetic commonly found in modern web apps. Prioritise function over form, clarity over decoration, and usability over visual spectacle. Do not add marketing copy, promotional language, slogans, taglines, buzzwords, unnecessary descriptions, oversized hero sections, exaggerated headings, decorative cards, gradient backgrounds, excessive whitespace, or filler content. Every element must serve a clear, practical purpose. Use concise, direct language with meaningful labels and no unnecessary text. Design interfaces that are information-dense where appropriate, with sensible spacing, restrained typography, clear visual hierarchy, and efficient use of screen space. Avoid the stereotypical SaaS landing-page aesthetic, excessive rounded corners, unnecessary shadows, gratuitous animations, and decorative UI elements that contribute nothing to usability. Do not invent features, metrics, testimonials, statistics, or placeholder sections just to fill space. Prefer established interface patterns, straightforward navigation, compact layouts, and intuitive interactions. Make the application feel like a serious, purpose-built tool designed for people who actually use it, not a marketing website, design portfolio, or AI-generated concept. Every design decision should improve usability, readability, accessibility, or efficiency. If an element does not provide meaningful value, remove it.

Gerber Studio is desktop-only, with a minimum workspace of 1200 × 640 CSS pixels. Use the full viewport, compact typography and spacing, dense operational panels and maximum useful preview area. Preserve that workspace through overflow on smaller viewports; do not add mobile layouts or small-screen acceptance targets. Retain keyboard accessibility, contrast, reduced-motion support and independent panel scrolling. The agent runs and reviews checks; routine testing and independently evidenced fixture approval do not require user review. Keep fixture validation separate from production implementation.

## Testing

- Prioritise fast iteration and building useful changes. Use judgement to test only behaviour that genuinely needs verification; do not run checks merely out of habit or to fill a checklist.
- Skip tests for documentation-only edits and simple, low-risk changes that can be confidently reviewed directly.
- For local behaviour changes, run the smallest relevant test cases or focused suite. Add regression coverage when it protects a meaningful behaviour or correctness constraint.
- Run the entire suite again only for major changes with broad impact, a concrete concern about wider regressions, an explicit user request, or a required milestone completion gate. Routine follow-ups do not reopen every milestone gate.
- Once relevant checks pass, stop testing and finish the change. Repeat or broaden checks only when subsequent changes, failures or unresolved concerns justify it; do not perform endless test/build/browser cycles.
- Apply the same judgement to type checks, lint, production builds and browser checks. Choose checks relevant to the affected contracts. Required pre-commit formatting and independently validated geometry references still apply.
- Report what was checked and any material verification limits concisely. Do not claim checks that were skipped or treat unnecessary checks as blockers.

## Browser filesystem compatibility

Never use external File System Access picker/handle APIs. Opening uses standard file inputs and dropped File objects; saving uses Blob/download links for Firefox compatibility. OPFS may be introduced only when necessary and with a documented storage need; it is not used by the current application. Keep `pnpm check:browser-apis` passing.
