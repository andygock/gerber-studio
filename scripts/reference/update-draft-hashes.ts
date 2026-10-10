import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Manifest, sha256 } from './verify.js';

// Explicit maintenance command; never run automatically from a verification suite.
const root = resolve('tests/fixtures');
const path = resolve(root, 'manifest.json');
const manifest = JSON.parse(readFileSync(path, 'utf8')) as Manifest;
if ([...manifest.fixtures, ...manifest.assemblies].some((f) => f.status === 'approved'))
  throw new Error(
    'Approved references require independent review; draft maintenance cannot modify their manifest.',
  );
for (const fixture of manifest.fixtures) {
  fixture.source_sha256 = sha256(readFileSync(resolve(root, fixture.source_file)));
  fixture.expected_sha256 = sha256(readFileSync(resolve(root, fixture.expected_file)));
}
for (const assembly of manifest.assemblies) {
  assembly.archive_sha256 = sha256(readFileSync(resolve(root, assembly.archive_file)));
  assembly.expected_sha256 = sha256(readFileSync(resolve(root, assembly.expected_file)));
}
writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
console.log('Updated draft checksums only. Record the rationale in the reference review report.');
