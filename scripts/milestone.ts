import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pythonExecutable } from './python.js';
import { sha256, verifyManifest } from './reference/verify.js';

export interface Check {
  name: string;
  executable: string;
  args: string[];
}
export interface CheckResult {
  name: string;
  exitCode: number;
  logSha256: string;
}
export type CheckRunner = (check: Check, root: string) => { exitCode: number; output: string };

const rootFiles = new Set([
  'AGENTS.md',
  'README.md',
  'GERBER_STUDIO_IMPLEMENTATION_PLAN.md',
  'STYLING.md',
  '.gitignore',
  '.gitattributes',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'tsconfig.base.json',
  'biome.json',
  'gerber.config.json',
  'vitest.config.ts',
  'playwright.config.ts',
]);
export function allowedPath(path: string): boolean {
  if (/(^|\/)(\.env[^/]*|[^/]*\.(pem|key)|credentials[^/]*|secrets?[^/]*)(\/|$)/i.test(path))
    return false;
  return (
    rootFiles.has(path) || /^(apps|packages|examples|scripts|tests|docs|\.github)\//.test(path)
  );
}

// Checks run as local child processes with a bounded 32 MiB captured-output buffer; stdout and stderr are retained together in the per-gate log for later hash verification.
const runCheck: CheckRunner = (check, root) => {
  const result = spawnSync(check.executable, check.args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  return {
    exitCode: result.status ?? 1,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}`,
  };
};

export class MilestoneWorkflow {
  constructor(
    readonly root: string,
    readonly runner: CheckRunner = runCheck,
  ) {}

  git(...args: string[]): string {
    return execFileSync('git', args, {
      cwd: this.root,
      encoding: 'utf8',
      windowsHide: true,
    }).trim();
  }
  id(id: string): void {
    if (!/^M\d{2}$/.test(id)) throw new Error('Expected milestone ID Mxx.');
    if (!existsSync(resolve(this.root, `docs/milestones/${id}.md`)))
      throw new Error(`Missing ExecPlan: ${id}`);
  }
  // Include staged/unstaged tracked edits and non-ignored untracked files so the scope gate cannot overlook work merely because it has not been staged.
  changedFiles(): string[] {
    return [
      ...new Set(
        [
          ...this.git('diff', '--name-only', '-z', 'HEAD').split('\0'),
          ...this.git('ls-files', '--others', '--exclude-standard', '-z').split('\0'),
        ].filter(Boolean),
      ),
    ];
  }
  assertScoped(): string[] {
    const files = this.changedFiles();
    const unexpected = files.filter((path) => !allowedPath(path));
    if (unexpected.length)
      throw new Error(
        `Unrelated/sensitive changes; stage manually only after resolving: ${unexpected.join(', ')}`,
      );
    return files;
  }
  clean(): void {
    if (this.git('status', '--porcelain'))
      throw new Error('Working tree must be clean; preserve changes on master.');
  }
  base(id: string): string {
    const recorded = this.git('config', '--get', `milestone.${id}.baseMain`);
    return this.git('rev-parse', `${recorded}^{commit}`);
  }
  assertMaster(): void {
    if (this.git('branch', '--show-current') !== 'master')
      throw new Error('Expected master branch; no branches will be created or switched.');
  }
  guard(id: string): void {
    this.id(id);
    this.assertMaster();
    if (this.git('tag', '--list', `milestone/${id}`))
      throw new Error(`Existing milestone/${id} tag.`);
    this.git('merge-base', '--is-ancestor', this.base(id), 'HEAD');
    this.assertScoped();
  }
  start(id: string): void {
    this.id(id);
    this.assertMaster();
    this.clean();
    if (this.git('tag', '--list', `milestone/${id}`))
      throw new Error('Milestone tag already exists.');
    if (this.git('config', '--default', '', '--get', `milestone.${id}.baseMain`))
      throw new Error('Milestone already started; resume it without starting again.');
    if (id !== 'M00') {
      const previous =
        id === 'M10'
          ? 'milestone/M08'
          : `milestone/M${String(Number(id.slice(1)) - 1).padStart(2, '0')}`;
      if (
        !this.git('tag', '--list', previous) ||
        this.git('cat-file', '-t', `refs/tags/${previous}`) !== 'tag'
      )
        throw new Error(`Missing annotated prerequisite: ${previous}`);
      this.git('merge-base', '--is-ancestor', `refs/tags/${previous}^{commit}`, 'HEAD');
    }
    const base = this.git('rev-parse', 'HEAD');
    this.git('config', `milestone.${id}.baseMain`, base);
    const plan = resolve(this.root, `docs/milestones/${id}.md`);
    writeFileSync(
      plan,
      readFileSync(plan, 'utf8').replace(/\*\*State:\*\* .*/, '**State:** IN_PROGRESS'),
    );
    const progress = resolve(this.root, 'docs/PROGRESS.md');
    writeFileSync(
      progress,
      readFileSync(progress, 'utf8')
        .replace(/\*\*Active milestone:\*\* .*/, `**Active milestone:** ${id}`)
        .replace(/\*\*Current branch:\*\* .*/, '**Current branch:** master'),
    );
  }
  // Hash path names and file bytes across the tracked plus non-ignored working tree; this detects verifier side effects even when HEAD stays fixed.
  fingerprint(): string {
    const files = [
      ...new Set(
        this.git('ls-files', '--cached', '--others', '--exclude-standard', '-z')
          .split('\0')
          .filter(Boolean),
      ),
    ].sort();
    const hash = createHash('sha256');
    for (const file of files) {
      hash.update(file + '\0');
      hash.update(
        existsSync(resolve(this.root, file)) ? readFileSync(resolve(this.root, file)) : '<deleted>',
      );
    }
    return hash.digest('hex');
  }
  checks(id: string): Check[] {
    if (
      ![
        'M00',
        'M01',
        'M02',
        'M03',
        'M04',
        'M05',
        'M06',
        'M07',
        'M08',
        'M10',
        'M11',
        'M12',
        'M13',
      ].includes(id)
    )
      throw new Error(`Verification gates NOT_IMPLEMENTED for ${id}.`);
    const pnpm = (name: string): Check =>
      process.platform === 'win32'
        ? { name, executable: 'cmd.exe', args: ['/d', '/s', '/c', `pnpm ${name}`] }
        : { name, executable: 'pnpm', args: [name] };
    const names = ['lint', 'typecheck', 'test:unit', 'build', 'test:reference'];
    if (id !== 'M00') names.push('test:parser-package', 'test:layers', 'test:svg', 'test:dxf');
    if (Number(id.slice(1)) >= 3) names.push('test:geometry');
    // M10 records fresh selection/viewer evidence separately; old browser receipts stay historical.
    // M11 also records fresh inspection evidence; earlier browser receipts stay historical.
    // M12/M13 carry fresh replacement/PDF evidence instead of relabelling historical browser receipts.
    if (Number(id.slice(1)) >= 4 && !['M10', 'M11', 'M12', 'M13'].includes(id))
      names.push('test:e2e');
    if (Number(id.slice(1)) >= 6) names.push('test:advanced');
    if (Number(id.slice(1)) >= 7) names.push('test:zip');
    if (id === 'M08') names.push('test:hardening', 'test:legacy');
    if (id === 'M10') names.push('test:legacy', 'test:selection');
    if (id === 'M11') names.push('test:legacy', 'test:inspection');
    if (id === 'M12') names.push('test:legacy', 'test:replacement');
    if (id === 'M13') names.push('test:legacy', 'test:pdf');
    return names.map(pnpm).concat(
      id === 'M00'
        ? [
            {
              name: 'test:dxf',
              executable: pythonExecutable(this.root),
              args: ['scripts/reference/validate_dxf.py'],
            },
          ]
        : [],
    );
  }
  verify(id: string): void {
    this.guard(id);
    const directory = resolve(this.root, `artifacts/milestones/${id}`);
    mkdirSync(directory, { recursive: true });
    const before = this.fingerprint();
    const head = this.git('rev-parse', 'HEAD');
    const results: CheckResult[] = [];
    for (const check of this.checks(id)) {
      console.log(`Verifying ${check.name}…`);
      const result = this.runner(check, this.root);
      writeFileSync(resolve(directory, `${check.name.replaceAll(':', '-')}.log`), result.output);
      results.push({
        name: check.name,
        exitCode: result.exitCode,
        logSha256: sha256(result.output),
      });
    }
    const approvals = verifyManifest(resolve(this.root, 'tests/fixtures'), true);
    if (Number(id.slice(1)) >= 3) {
      const manifest = JSON.parse(
        readFileSync(resolve(this.root, 'tests/fixtures/manifest.json'), 'utf8'),
      ) as { fixtures: { id: string; status: string }[] };
      for (let n = 7; n <= 19; n++) {
        const fixture = `F${String(n).padStart(3, '0')}`;
        if (!manifest.fixtures.some((f) => f.id === fixture && f.status === 'approved'))
          approvals.push(`Independent approval pending: ${fixture}`);
      }
    }
    const after = this.fingerprint();
    if (Number(id.slice(1)) >= 6) {
      const review = JSON.parse(
        readFileSync(resolve(this.root, 'tests/fixtures/m06/review.json'), 'utf8'),
      ) as { status: string; reviewer: string; fixtures: string[] };
      if (review.status !== 'approved' || !review.reviewer || review.fixtures.length !== 22)
        approvals.push('M06 independent reference approval is incomplete.');
      for (let n = 20; n <= 41; n++) {
        const fixture = `F${String(n).padStart(3, '0')}`;
        const facts = JSON.parse(
          readFileSync(
            resolve(this.root, `tests/fixtures/m06/${fixture.toLowerCase()}.json`),
            'utf8',
          ),
        ) as { review_status: string };
        if (facts.review_status !== 'approved' || !review.fixtures.includes(fixture))
          approvals.push(`Independent approval pending: ${fixture}`);
      }
    }
    if (Number(id.slice(1)) >= 7) {
      const review = JSON.parse(
        readFileSync(resolve(this.root, 'tests/fixtures/m07/review.json'), 'utf8'),
      );
      if (
        review.status !== 'approved' ||
        !review.reviewer ||
        review.ready !== 4 ||
        review.entries !== 6
      )
        approvals.push('M07 independent archive approval is incomplete.');
    }
    if (id === 'M08') {
      const review = JSON.parse(
        readFileSync(resolve(this.root, 'tests/fixtures/m08/review.json'), 'utf8'),
      );
      if (
        review.status !== 'approved' ||
        !review.reviewer ||
        JSON.stringify(review.fixtures) !== JSON.stringify(['F042', 'F043', 'F044'])
      )
        approvals.push('M08 independent geometry approval is incomplete.');
    }
    if (id === 'M10') {
      const review = JSON.parse(
        readFileSync(resolve(this.root, 'tests/fixtures/selection/review.json'), 'utf8'),
      );
      if (review.status !== 'approved' || !review.reviewer)
        approvals.push('M10 independent selection/matching approval is incomplete.');
    }
    const audit = {
      id,
      branch: this.git('branch', '--show-current'),
      baseMain: this.base(id),
      fingerprint: after,
      verifiedAt: new Date().toISOString(),
      results,
      approvals,
      unchanged: before === after,
    };
    writeFileSync(resolve(directory, 'verification.json'), JSON.stringify(audit, null, 2) + '\n');
    if (before !== after)
      throw new Error('Checks modified source files; inspect changes and verify again.');
    this.assertVerifiedHead(head);
    if (results.some((r) => r.exitCode !== 0) || approvals.length)
      throw new Error(`Milestone gates failed. See ${directory}. ${approvals.join('; ')}`);
  }
  checkpoint(
    id: string,
    message = `chore(${id.toLowerCase()}): checkpoint milestone progress`,
  ): void {
    this.guard(id);
    const files = this.assertScoped();
    if (!files.length) throw new Error('No milestone changes to checkpoint.');
    this.git('add', '--', ...files);
    const targetTree = this.git('write-tree');
    this.git('commit', '-m', message);
    this.assertMaster();
    this.clean();
    if (this.git('rev-parse', 'HEAD^{tree}') !== targetTree)
      throw new Error('Commit hook changed verified tree; inspect changes before continuing.');
  }
  assertVerifiedHead(head: string): void {
    this.assertMaster();
    if (this.git('rev-parse', 'HEAD') !== head)
      throw new Error('HEAD changed during verification; inspect changes and verify again.');
  }
  // Completion re-runs all gates against the exact current master state, then verifies the report and commit tree before creating an annotated local tag.
  complete(id: string): void {
    this.guard(id);
    this.verify(id);
    this.guard(id);
    const directory = resolve(this.root, `artifacts/milestones/${id}`);
    const audit = JSON.parse(readFileSync(resolve(directory, 'verification.json'), 'utf8')) as {
      fingerprint: string;
      results: CheckResult[];
    };
    if (audit.fingerprint !== this.fingerprint())
      throw new Error('Verification audit no longer matches source.');
    for (const result of audit.results) {
      if (
        sha256(readFileSync(resolve(directory, `${result.name.replaceAll(':', '-')}.log`))) !==
        result.logSha256
      )
        throw new Error('Verification log mismatch.');
    }
    const planPath = resolve(this.root, `docs/milestones/${id}.md`);
    const plan = readFileSync(planPath, 'utf8');
    const acceptance = plan.split('## Acceptance criteria')[1]?.split('\n## ')[0];
    const pendingCriteria = acceptance
      ?.split('\n')
      .filter((line) => line.includes('- [ ]') && !line.startsWith('- [ ] Actual M00 completion'));
    if (!acceptance || pendingCriteria?.length)
      throw new Error('ExecPlan acceptance criteria need completed evidence before completion.');
    writeFileSync(
      planPath,
      plan
        .replace(/\*\*State:\*\* .*/, '**State:** COMPLETED')
        .replace('- [ ] Actual M00 completion', '- [x] Actual M00 completion')
        .replace('| Guarded completion | PENDING |', '| Guarded completion | PASS |') +
        `\n## Guarded completion audit\n\nAll ${audit.results.length} mandatory gates passed: ${audit.results.map((result) => result.name).join(', ')}. Source fingerprint ${audit.fingerprint}; per-gate log hashes are retained in artifacts/milestones/${id}/verification.json. No source changes occurred during verification.\n`,
    );
    const progressPath = resolve(this.root, 'docs/PROGRESS.md');
    const previousProgress = readFileSync(progressPath, 'utf8');
    writeFileSync(
      progressPath,
      readFileSync(progressPath, 'utf8')
        .replace(/\*\*Status:\*\* .*/, `**Status:** ${id}_COMPLETED`)
        .replace(/\*\*Last completed milestone:\*\* .*/, `**Last completed milestone:** ${id}`)
        .replace(/\*\*Current branch:\*\* .*/, '**Current branch:** master')
        .replace(/\*\*Last verified tag:\*\* .*/, `**Last verified tag:** milestone/${id}`),
    );
    try {
      const message = {
        M00: 'chore(m00): initialise project and trusted fixture workflow',
        M01: 'feat(m01): basic Gerber preview and DXF SVG conversion',
        M02: 'feat(m02): core Gerber syntax and interpreter',
        M03: 'feat(m03): precision geometry, arcs, regions and polarity',
        M04: 'feat(m04): production SVG and interactive viewer',
        M05: 'feat(m05): complete verified DXF R2013 export',
        M06: 'feat(m06): complete verified advanced Gerber coverage',
        M07: 'feat(m07): complete verified ZIP imports and batch exports',
        M08: 'feat(m08): complete verified compatibility and performance hardening',
        M10: 'feat(m10): complete verified geometry selection and pattern matching',
        M11: 'feat(m11): complete verified artwork inspection and measurement',
        M12: 'feat(m12): complete verified DXF pattern replacement',
        M13: 'feat(m13): complete verified vector PDF exports',
      }[id];
      if (!message) throw new Error(`Missing completion message for ${id}.`);
      this.checkpoint(id, message);
      const targetTree = this.git('rev-parse', 'HEAD^{tree}');
      this.guard(id);
      this.clean();
      if (this.git('status', '--porcelain') || this.git('rev-parse', 'HEAD^{tree}') !== targetTree)
        throw new Error('Commit hook changed verified tree; no tag created.');
      this.git(
        'tag',
        '-a',
        `milestone/${id}`,
        '-m',
        `${id}: mandatory checks and independently reviewed fixtures verified`,
      );
      console.log(`Completed ${id} on master with annotated milestone/${id}; no remote push.`);
    } catch (error) {
      // Preserve all Git state; make the handover truthful when a hook or tagging step fails.
      writeFileSync(
        planPath,
        readFileSync(planPath, 'utf8')
          .replace(/\*\*State:\*\* .*/, '**State:** VERIFIED_GIT_FAILED')
          .replace('- [x] Actual M00 completion', '- [ ] Actual M00 completion'),
      );
      writeFileSync(
        progressPath,
        previousProgress
          .replace(/\*\*Status:\*\* .*/, '**Status:** VERIFIED_GIT_FAILED')
          .replace(
            /\*\*Current branch:\*\* .*/,
            `**Current branch:** ${this.git('branch', '--show-current')}`,
          ),
      );
      throw error;
    }
  }
}

if (process.argv[1]?.endsWith('milestone.ts')) {
  try {
    const workflow = new MilestoneWorkflow(process.cwd());
    const action = process.argv[2];
    const id = process.argv[3] ?? '';
    if (action === 'start') workflow.start(id);
    else if (action === 'checkpoint') workflow.checkpoint(id, process.argv[4]);
    else if (action === 'verify') workflow.verify(id);
    else if (action === 'complete') workflow.complete(id);
    else throw new Error('Use start/checkpoint/verify/complete Mxx.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
