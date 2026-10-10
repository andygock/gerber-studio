import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allowedPath, type CheckRunner, MilestoneWorkflow } from '../../scripts/milestone.js';
import { sha256 } from '../../scripts/reference/verify.js';

const pass: CheckRunner = () => ({
  exitCode: 0,
  output: 'Synthetic check PASS in disposable workflow test\n',
});
function repository(runner: CheckRunner = pass) {
  const root = mkdtempSync(resolve(tmpdir(), 'gerber-milestone-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  git('init', '-b', 'main');
  git('config', 'user.name', 'Workflow Test');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'core.autocrlf', 'false');
  mkdirSync(resolve(root, 'docs/milestones'), { recursive: true });
  mkdirSync(resolve(root, 'tests'), { recursive: true });
  cpSync(resolve('tests/fixtures'), resolve(root, 'tests/fixtures'), {
    recursive: true,
    filter: (path) => !path.includes('downloads'),
  });
  const sandboxManifestPath = resolve(root, 'tests/fixtures/manifest.json');
  const sandboxManifest = JSON.parse(readFileSync(sandboxManifestPath, 'utf8'));
  // Keep refusal scenarios independent of the real project's eventual approval state.
  for (const fixture of [...sandboxManifest.fixtures, ...sandboxManifest.assemblies]) {
    fixture.status = 'draft';
    fixture.reviewer = null;
    fixture.reviewed_at = null;
    fixture.independent_renderer = null;
    delete fixture.review_file;
    delete fixture.review_sha256;
    const expectedPath = resolve(root, 'tests/fixtures', fixture.expected_file);
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    expected.review_status = 'draft';
    writeFileSync(expectedPath, JSON.stringify(expected));
    fixture.expected_sha256 = sha256(readFileSync(expectedPath));
  }
  writeFileSync(sandboxManifestPath, JSON.stringify(sandboxManifest));
  writeFileSync(resolve(root, '.gitignore'), 'artifacts/\n');
  writeFileSync(
    resolve(root, 'docs/milestones/M00.md'),
    '**State:** IN_PROGRESS\n## Acceptance criteria\n- [x] Synthetic gate\n- [ ] Actual M00 completion creates the commit and tag\n## Test evidence\nSynthetic fixture approval used only for Git-flow tests.\n',
  );
  writeFileSync(
    resolve(root, 'docs/PROGRESS.md'),
    '**Status:** IN_PROGRESS\n**Active milestone:** M00\n**Last completed milestone:** None\n**Current branch:** main\n**Last verified tag:** None\n',
  );
  git('add', '.');
  git('commit', '-m', 'baseline');
  const workflow = new MilestoneWorkflow(root, runner);
  workflow.start('M00');
  return { root, git, workflow };
}
function syntheticApprovals(root: string) {
  // Artificial approvals exercise guards; they are never copied into project truth.
  const manifestPath = resolve(root, 'tests/fixtures/manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const evidence = 'SYNTHETIC WORKFLOW TEST ONLY. Not an independent review.\n';
  writeFileSync(resolve(root, 'tests/fixtures/review.txt'), evidence);
  for (const fixture of [...manifest.fixtures, ...manifest.assemblies]) {
    fixture.status = 'approved';
    fixture.reviewer = 'Synthetic tester';
    fixture.reviewed_at = '2026-10-11';
    fixture.independent_renderer = 'Synthetic test';
    fixture.review_file = 'review.txt';
    fixture.review_sha256 = sha256(evidence);
    const expectedPath = resolve(root, 'tests/fixtures', fixture.expected_file);
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    expected.review_status = 'approved';
    writeFileSync(expectedPath, JSON.stringify(expected));
    fixture.expected_sha256 = sha256(readFileSync(expectedPath));
  }
  writeFileSync(manifestPath, JSON.stringify(manifest));
}

describe('single-checkout milestone workflow in disposable repositories', () => {
  it('checkpoints, squashes once onto main and creates an annotated tag', () => {
    const { root, git, workflow } = repository();
    syntheticApprovals(root);
    workflow.checkpoint('M00');
    writeFileSync(resolve(root, 'README.md'), 'M00 synthetic implementation\n');
    const baseline = git('rev-parse', 'main');
    workflow.complete('M00');
    expect(git('branch', '--show-current')).toBe('main');
    expect(git('rev-list', '--count', `${baseline}..main`)).toBe('1');
    expect(git('cat-file', '-t', 'refs/tags/milestone/M00')).toBe('tag');
    expect(git('status', '--porcelain')).toBe('');
    expect(readFileSync(resolve(root, 'docs/milestones/M00.md'), 'utf8')).toContain('COMPLETED');
    expect(readFileSync(resolve(root, 'docs/milestones/M00.md'), 'utf8')).toContain(
      '- [x] Actual M00 completion',
    );
  });
  it('refuses drafts and preserves branch and changes', () => {
    const { root, git, workflow } = repository();
    writeFileSync(resolve(root, 'README.md'), 'pending\n');
    expect(() => workflow.complete('M00')).toThrow('Independent approval pending');
    expect(git('branch', '--show-current')).toBe('milestone/M00');
    expect(git('tag', '--list')).toBe('');
    expect(readFileSync(resolve(root, 'README.md'), 'utf8')).toBe('pending\n');
  });
  it('refuses failed verification and retains logs', () => {
    const { root, git, workflow } = repository(() => ({
      exitCode: 1,
      output: 'intentional failure',
    }));
    syntheticApprovals(root);
    expect(() => workflow.complete('M00')).toThrow('Milestone gates failed');
    expect(git('branch', '--show-current')).toBe('milestone/M00');
    expect(readFileSync(resolve(root, 'artifacts/milestones/M00/build.log'), 'utf8')).toContain(
      'intentional failure',
    );
  });
  it('rejects moved main, wrong branch and existing tag', () => {
    const { git, workflow } = repository();
    const base = git('rev-parse', 'main');
    git('commit', '--allow-empty', '-m', 'checkpoint');
    git('branch', '-f', 'main', 'HEAD');
    expect(() => workflow.guard('M00')).toThrow('main moved');
    git('branch', '-f', 'main', base);
    git('tag', '-a', 'milestone/M00', '-m', 'synthetic');
    expect(() => workflow.guard('M00')).toThrow('Existing');
    git('switch', 'main');
    expect(() => workflow.guard('M00')).toThrow('Expected milestone/M00 branch');
  });
  it('rejects unrelated and sensitive files without staging', () => {
    const { root, git, workflow } = repository();
    writeFileSync(resolve(root, 'unrelated.txt'), 'preserve\n');
    expect(() => workflow.checkpoint('M00')).toThrow('Unrelated/sensitive');
    expect(git('diff', '--cached', '--name-only')).toBe('');
    expect(allowedPath('scripts/private.key')).toBe(false);
    expect(allowedPath('biome.json')).toBe(true);
    expect(allowedPath('eslint.config.mjs')).toBe(false);
    expect(allowedPath('apps/web/.env.local')).toBe(false);
  });
  it('honours rejecting Git hooks and does not tag', () => {
    const { root, git, workflow } = repository();
    syntheticApprovals(root);
    writeFileSync(resolve(root, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    expect(() => workflow.complete('M00')).toThrow();
    expect(git('branch', '--show-current')).toBe('milestone/M00');
    expect(git('tag', '--list')).toBe('');
    expect(git('diff', '--cached', '--name-only')).not.toBe('');
    expect(readFileSync(resolve(root, 'docs/milestones/M00.md'), 'utf8')).toContain(
      'VERIFIED_GIT_FAILED',
    );
  });
  it('detects checks that modify sources', () => {
    const { root, workflow } = repository((_check, directory) => {
      writeFileSync(resolve(directory, 'README.md'), 'changed by check\n');
      return { exitCode: 0, output: 'changed source' };
    });
    syntheticApprovals(root);
    expect(() => workflow.verify('M00')).toThrow('Checks modified source');
  });
  it('refuses tampered verification logs before integration', () => {
    const { root, git, workflow } = repository((check, directory) => {
      if (check.name === 'test:dxf')
        writeFileSync(resolve(directory, 'artifacts/milestones/M00/lint.log'), 'tampered');
      return { exitCode: 0, output: 'synthetic PASS' };
    });
    syntheticApprovals(root);
    expect(() => workflow.complete('M00')).toThrow('Verification log mismatch');
    expect(git('branch', '--show-current')).toBe('milestone/M00');
    expect(git('tag', '--list')).toBe('');
  });
});
