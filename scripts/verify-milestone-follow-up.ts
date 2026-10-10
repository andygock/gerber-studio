import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MilestoneWorkflow } from './milestone.js';
import { sha256, verifyManifest } from './reference/verify.js';

const id = process.argv[2] ?? '',
  root = process.cwd(),
  workflow = new MilestoneWorkflow(root);
workflow.id(id);
if (workflow.git('branch', '--show-current') !== `milestone/${id}`)
  throw new Error('Use the matching milestone branch.');
if (workflow.git('cat-file', '-t', `refs/tags/milestone/${id}`) !== 'tag')
  throw new Error('A completed annotated milestone tag is required.');
workflow.git('merge-base', '--is-ancestor', `refs/tags/milestone/${id}^{commit}`, 'main');
workflow.git('merge-base', '--is-ancestor', 'main', 'HEAD');
workflow.assertScoped();
const main = workflow.git('rev-parse', 'main'),
  before = workflow.fingerprint();
const directory = resolve(`artifacts/milestones/${id}/follow-up`);
mkdirSync(directory, { recursive: true });
const results = [];
for (const check of workflow.checks(id)) {
  console.log(`Verifying follow-up ${check.name}…`);
  const result = spawnSync(check.executable, check.args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}`;
  writeFileSync(resolve(directory, `${check.name.replaceAll(':', '-')}.log`), output);
  results.push({ name: check.name, exitCode: result.status ?? 1, logSha256: sha256(output) });
}
const approvals = verifyManifest(resolve('tests/fixtures'), true),
  after = workflow.fingerprint();
writeFileSync(
  resolve(directory, 'verification.json'),
  JSON.stringify(
    {
      id,
      mode: 'post-completion follow-up; existing tags preserved',
      main,
      fingerprint: after,
      results,
      approvals,
      unchanged: before === after,
    },
    null,
    2,
  ),
);
if (before !== after || workflow.git('rev-parse', 'main') !== main)
  throw new Error('Source or main changed during verification.');
if (results.some((r) => r.exitCode !== 0) || approvals.length)
  throw new Error(`Follow-up gates failed; see ${directory}.`);
console.log(`PASS ${id} follow-up: all ${results.length} gates; existing history/tags unchanged.`);
