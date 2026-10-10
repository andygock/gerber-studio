import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkStyles } from '../../scripts/check-styles.js';
import { pythonExecutable } from '../../scripts/python.js';
import { verifyManifest } from '../../scripts/reference/verify.js';

describe('reference integrity', () => {
  it('draft migration restricts scaling to operation coordinates and retains aperture dimensions', () => {
    const directory = mkdtempSync(resolve(tmpdir(), 'gerber-migration-'));
    mkdirSync(resolve(directory, 'scripts/reference'), { recursive: true });
    cpSync(
      'scripts/reference/prepare-drafts.py',
      resolve(directory, 'scripts/reference/prepare-drafts.py'),
    );
    cpSync('tests/fixtures', resolve(directory, 'tests/fixtures'), {
      recursive: true,
      filter: (path) => !path.includes('downloads'),
    });
    const manifestPath = resolve(directory, 'tests/fixtures/manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    for (const fixture of [...manifest.fixtures, ...manifest.assemblies]) fixture.status = 'draft';
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const source =
      'G04 Legacy rectangle*\n%FSLAX24Y24*%\n%MOMM*%\n%ADD10R,4.000X2.000*%\nD10*\nX050000Y050000D03*\nM02*\n';
    const path = resolve(directory, 'tests/fixtures/gerber/f002-rect-flash.gbr');
    writeFileSync(path, source);
    execFileSync(
      pythonExecutable(process.cwd()),
      [resolve(directory, 'scripts/reference/prepare-drafts.py')],
      { windowsHide: true },
    );
    const migrated = readFileSync(path, 'utf8');
    expect(migrated).toContain('%FSLAX26Y26*%');
    expect(migrated).toContain('%ADD10R,4.000X2.000*%');
    expect(migrated).toContain('X05000000Y05000000D03*');
  });
  it('validates the seed manifest and registered hashes without approving it', () => {
    expect(verifyManifest(resolve('tests/fixtures'))).toEqual([]);
    const path = resolve('tests/fixtures/manifest.json');
    const before = readFileSync(path, 'utf8');
    verifyManifest(resolve('tests/fixtures'), true);
    expect(readFileSync(path, 'utf8')).toBe(before);
  });
  it('rejects tampered source, approval without provenance and schema drift', () => {
    const root = mkdtempSync(resolve(tmpdir(), 'gerber-manifest-'));
    cpSync(resolve('tests/fixtures'), root, {
      recursive: true,
      filter: (path) => !path.includes('downloads'),
    });
    const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8'));
    writeFileSync(resolve(root, manifest.fixtures[0].source_file), 'tampered');
    expect(verifyManifest(root).some((message) => message.includes('Checksum mismatch'))).toBe(
      true,
    );
    manifest.fixtures[0].status = 'approved';
    manifest.fixtures[0].reviewer = null;
    writeFileSync(resolve(root, 'manifest.json'), JSON.stringify(manifest));
    expect(verifyManifest(root)).toContain('Missing independent review: F001');
    manifest.fixtures[0].accidentalField = true;
    writeFileSync(resolve(root, 'manifest.json'), JSON.stringify(manifest));
    expect(verifyManifest(root)[0]).toContain('Manifest schema');
  });
});

describe('style policy', () => {
  it('rejects prohibited frameworks, directives and non-module component styles', () => {
    const root = mkdtempSync(resolve(tmpdir(), 'gerber-styles-'));
    mkdirSync(resolve(root, 'app'));
    writeFileSync(
      resolve(root, 'package.json'),
      JSON.stringify({ dependencies: { tailwindcss: '1.0.0' } }),
    );
    writeFileSync(resolve(root, 'app/page.css'), '@apply flex;');
    expect(checkStyles(root)).toHaveLength(3);
  });
});

describe('parser boundary', () => {
  it('has no runtime dependencies or production implementation in M00', () => {
    const manifest = JSON.parse(readFileSync('packages/gerber-parser/package.json', 'utf8'));
    expect(manifest.dependencies).toBeUndefined();
    const code = readFileSync('packages/gerber-parser/src/index.ts', 'utf8');
    expect(code).not.toMatch(/from\s+['"](?:node:|react|next|.*geometry|.*exporter|.*interpreter)/);
    expect(code).not.toMatch(/\b(?:window|document|Buffer|File|Blob)\b/);
    expect(code).toContain("parserImplementationStatus = 'NOT_IMPLEMENTED'");
  });
});
