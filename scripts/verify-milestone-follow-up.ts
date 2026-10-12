import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MilestoneWorkflow } from './milestone.js';
import { sha256, verifyManifest } from './reference/verify.js';

export function verifyMilestoneFollowUp(
  id: string,
  workflow = new MilestoneWorkflow(process.cwd()),
): void {
  const root = workflow.root;
  workflow.id(id);
  workflow.assertMaster();
  if (workflow.git('cat-file', '-t', `refs/tags/milestone/${id}`) !== 'tag')
    throw new Error('A completed annotated milestone tag is required.');
  // Follow-up checks apply only after the annotated completion tag is already in history; this path records new evidence without moving the historical tag.
  workflow.git('merge-base', '--is-ancestor', `refs/tags/milestone/${id}^{commit}`, 'HEAD');
  workflow.assertScoped();
  const head = workflow.git('rev-parse', 'HEAD'),
    before = workflow.fingerprint();
  const directory = resolve(root, `artifacts/milestones/${id}/follow-up`);
  mkdirSync(directory, { recursive: true });
  const results = [];
  for (const check of workflow.checks(id)) {
    console.log(`Verifying follow-up ${check.name}…`);
    const result = workflow.runner(check, root);
    const output = result.output;
    writeFileSync(resolve(directory, `${check.name.replaceAll(':', '-')}.log`), output);
    results.push({ name: check.name, exitCode: result.exitCode, logSha256: sha256(output) });
  }
  // Compare source fingerprints around the gates so follow-up evidence cannot claim a clean recheck if a verifier changed tracked or non-ignored source.
  const approvals = verifyManifest(resolve(root, 'tests/fixtures'), true),
    after = workflow.fingerprint();
  writeFileSync(
    resolve(directory, 'verification.json'),
    JSON.stringify(
      {
        id,
        mode: 'post-completion follow-up; existing tags preserved',
        branch: 'master',
        head,
        fingerprint: after,
        results,
        approvals,
        unchanged: before === after,
      },
      null,
      2,
    ),
  );
  if (before !== after) throw new Error('Source changed during verification.');
  workflow.assertVerifiedHead(head);
  if (results.some((r) => r.exitCode !== 0) || approvals.length)
    throw new Error(`Follow-up gates failed; see ${directory}.`);
  console.log(
    `PASS ${id} follow-up: all ${results.length} gates; existing history/tags unchanged.`,
  );
}

if (process.argv[1]?.endsWith('verify-milestone-follow-up.ts')) {
  verifyMilestoneFollowUp(process.argv[2] ?? '');
}
