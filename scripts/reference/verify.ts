import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv } from 'ajv';

export interface Fixture {
  id: string;
  source_file: string;
  source_sha256: string;
  expected_file: string;
  expected_sha256: string;
  status: string;
  independent_renderer: string | null;
  reviewer: string | null;
  reviewed_at: string | null;
  review_file?: string;
  review_sha256?: string;
}
export interface Assembly extends Omit<Fixture, 'source_file' | 'source_sha256'> {
  archive_file: string;
  archive_sha256: string;
  sources: string[];
}
interface ReferenceFile {
  path: string;
  sha256: string;
  origin: string;
}
export interface Manifest {
  fixtures: Fixture[];
  assemblies: Assembly[];
  reference_files?: ReferenceFile[];
}
export const sha256 = (bytes: string | Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');

export function verifyManifest(root: string, requireApproval = false): string[] {
  const failures: string[] = [];
  const schema = JSON.parse(
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'manifest.schema.json'), 'utf8'),
  ) as object;
  const manifest: unknown = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8'));
  const validate = new Ajv({ allErrors: true }).compile(schema);
  if (!validate(manifest)) return [`Manifest schema: ${JSON.stringify(validate.errors)}`];
  const typed = manifest as Manifest;
  const ids = new Set<string>();
  // Manifest paths are relative to the fixture root; reject traversal before opening any source or golden so hashes cannot validate files outside the fixture tree.
  function checkFile(path: string, hash: string) {
    const absolute = resolve(root, path);
    if (!absolute.startsWith(resolve(root) + sep)) {
      failures.push(`Unsafe path: ${path}`);
      return;
    }
    if (!existsSync(absolute) || sha256(readFileSync(absolute)) !== hash)
      failures.push(`Checksum mismatch: ${path}`);
  }
  for (const entry of [...typed.fixtures, ...typed.assemblies]) {
    if (ids.has(entry.id)) failures.push(`Duplicate ID: ${entry.id}`);
    ids.add(entry.id);
    if ('source_file' in entry) checkFile(entry.source_file, entry.source_sha256);
    else {
      checkFile(entry.archive_file, entry.archive_sha256);
      if (entry.sources.some((id) => !typed.fixtures.some((f) => f.id === id)))
        failures.push(`Unknown assembly source: ${entry.id}`);
    }
    checkFile(entry.expected_file, entry.expected_sha256);
    if (!existsSync(resolve(root, entry.expected_file))) continue;
    const expected = JSON.parse(readFileSync(resolve(root, entry.expected_file), 'utf8')) as Record<
      string,
      unknown
    >;
    if (
      (expected.fixture_id ?? expected.assembly_id) !== entry.id ||
      expected.review_status !== entry.status
    )
      failures.push(`Expected metadata mismatch: ${entry.id}`);
    if (typeof expected.tolerance_mm !== 'number' || expected.tolerance_mm <= 0)
      failures.push(`Invalid tolerance: ${entry.id}`);
    if ('source_file' in entry) {
      const bounds = expected.bounds_mm;
      if (
        !Array.isArray(bounds) ||
        bounds.length !== 4 ||
        !bounds.every(Number.isFinite) ||
        bounds[0] > bounds[2] ||
        bounds[1] > bounds[3]
      )
        failures.push(`Invalid bounds: ${entry.id}`);
      if (
        typeof expected.area_mm2 !== 'number' ||
        !Number.isFinite(expected.area_mm2) ||
        expected.area_mm2 <= 0 ||
        !Number.isInteger(expected.holes) ||
        Number(expected.holes) < 0
      )
        failures.push(`Invalid analytical geometry: ${entry.id}`);
    }
    // Approval is a provenance record, not a parser/test result: require a named reviewer, independent renderer, date and separately hashed review evidence.
    if (entry.status === 'approved') {
      if (
        !entry.reviewer?.trim() ||
        !entry.independent_renderer?.trim() ||
        !entry.reviewed_at ||
        !/^\d{4}-\d{2}-\d{2}$/.test(entry.reviewed_at) ||
        !entry.review_file ||
        !entry.review_sha256
      )
        failures.push(`Missing independent review: ${entry.id}`);
      else checkFile(entry.review_file, entry.review_sha256);
    }
  }
  for (const file of typed.reference_files ?? []) checkFile(file.path, file.sha256);
  if (requireApproval) {
    for (const id of ['F001', 'F002', 'F003', 'F004', 'F005', 'F006', 'A001']) {
      if (
        ![...typed.fixtures, ...typed.assemblies].some(
          (f) => f.id === id && f.status === 'approved',
        )
      )
        failures.push(`Independent approval pending: ${id}`);
    }
  }
  return failures;
}

if (process.argv[1]?.endsWith('verify.ts')) {
  const failures = verifyManifest(
    resolve('tests/fixtures'),
    process.argv.includes('--require-approved'),
  );
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
  } else
    console.log(
      'PASS: manifest schema, unique IDs, analytical metadata and all registered SHA-256 hashes. Approval records checked where present.',
    );
}
