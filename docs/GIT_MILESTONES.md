# Milestone Git workflow (no worktrees)

One working directory, one writing Codex process. No Git worktrees or parallel editing agents. Use `main` plus ordinary short-lived `milestone/Mxx` branches checked out in the same directory.

## Implemented M00 workflow

`scripts/milestone.ts` implements these commands, with disposable-repository tests under `tests/unit/milestone.test.ts`. `verify` records individual command logs, exit codes, log hashes, source fingerprint and approval failures under ignored `artifacts/milestones/Mxx/`. Later milestones must add explicit verification gate lists; they cannot inherit M00 checks as a claim of coverage.

The M00 bootstrap branch was created manually from main e6a955e; `git config milestone.M00.baseMain e6a955e` records the baseline. Normal `start` records that baseline automatically. After copying/restoring an interrupted checkout, recover a missing config only from documented milestone-start evidence, never by assuming a newly moved main is correct.

1. `git status --short --branch`; abort on unrelated changes that might be overwritten.
2. `pnpm milestone:start M03` checks prerequisites, creates/checks out `milestone/M03` in the same checkout, updates progress and confirms expected branch.
3. During implementation, `pnpm milestone:checkpoint M03` stages **only milestone paths**, writes progress, and commits to the milestone branch (even if known tests fail, with accurate report).
4. `pnpm milestone:verify M03` executes mandatory milestone checks, captures logs and exit codes and validates fixture approvals.
5. `pnpm milestone:complete M03` refuses any missing/failed checks. It records the final report, stages allowed milestone files, creates a final branch commit, ensures working tree clean and unchanged `main`, then checks out `main`, runs `git merge --ff-only refs/heads/milestone/M03`, verifies the unchanged tested tree and preserved checkpoint history, and creates an annotated tag `milestone/M03`.
6. If a gate, merge or final check fails, stop safely; preserve branch commits and progress. Do not reset, discard, amend or force-push.
7. Do not automatically push remote Git or create releases.

M00 is a bootstrap special case: make a clean initial `main` commit, create `milestone/M00` manually, then develop and test the automation using a disposable separate **repository** (not a worktree). The script must protect against moving `main`, unrelated changes, untracked sensitive files, existing milestone tag, Git hooks and audit log mismatches.

Commits should be scoped: `feat(m03): precision geometry ...`, `feat(m05): DXF R2013 ...`. Checkpoint commits are local history on a milestone branch; the final main branch has one commit per verified milestone. Tag the resulting main-branch commit.

Do not use `git worktree` anywhere in milestone scripts, documentation or agent operations except this explicit prohibition.

A correction discovered after local milestone completion stays on the matching milestone branch and preserves the existing annotated tag and commits. Run `pnpm exec tsx scripts/verify-milestone-follow-up.ts Mxx` to rerun the same mandatory gates with source/main stability and scope checks. Commit the verified correction separately and advance main by fast-forward; never rewrite prior history to conceal it.
