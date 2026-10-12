import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { pythonExecutable } from './python.js';
import { sha256 } from './reference/verify.js';

// The archive hash binds this audit to the locally inventoried official corpus; passing classifications
// record this interpreter's current result, not independent proof of geometry.
const archive = 'tests/fixtures/official/downloads/gerber-layer-format-test-files_en.zip';
const inventory = JSON.parse(readFileSync('tests/fixtures/official/inventory.json', 'utf8')) as {
  files: { name: string; sha256: string }[];
};
if (
  sha256(readFileSync(archive)) !==
  inventory.files.find((f) => f.name === archive.split('/').at(-1))?.sha256
)
  throw new Error('Official archive checksum mismatch.');
const files = JSON.parse(
  execFileSync(
    pythonExecutable(process.cwd()),
    [
      '-c',
      'import json,zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({n:z.read(n).decode("ascii") for n in z.namelist() if n.endswith(".gbr")}))',
      archive,
    ],
    { encoding: 'utf8', windowsHide: true },
  ),
) as Record<string, string>;
const cases = Object.entries(files).map(([path, source]) => {
  const result = interpretGerber(source);
  const features = [
    ...new Set(
      result.parseResult.commands.flatMap((c) =>
        c.kind === 'parameter'
          ? [c.parameter.code]
          : c.kind === 'operation'
            ? c.gCodes.map((g) => `G${g}`)
            : [],
      ),
    ),
  ].sort();
  return {
    file: path.split('/').at(-1),
    source_sha256: sha256(source),
    features,
    syntax: result.parseResult.diagnostics.some((d) => d.severity === 'error')
      ? 'DIAGNOSED'
      : 'PASS',
    classification: result.geometry
      ? 'SUPPORTED'
      : result.parseResult.diagnostics.some((d) => d.severity === 'error')
        ? 'INVALID'
        : result.diagnostics.some((d) => d.code.includes('UNSUPPORTED'))
          ? 'UNSUPPORTED'
          : 'INVALID',
    geometry: result.geometry ? 'SUPPORTED' : 'DIAGNOSED',
    diagnostics: result.diagnostics.map(({ severity, code, message }) => ({
      severity,
      code,
      message,
    })),
    area_mm2: result.geometry?.areaMm2 ?? null,
  };
});
writeFileSync(
  process.argv[2] ?? 'tests/compatibility/m06-official-audit.json',
  JSON.stringify(
    {
      date: '2026-10-11',
      revision: '2026.05',
      archive_sha256: sha256(readFileSync(archive)),
      scope:
        'Every .gbr in hash-verified local official archive; support is not numerical reference approval. Source bytes/PNG remain ignored pending redistribution review.',
      cases,
    },
    null,
    2,
  ),
);
console.log(
  `AUDITED ${cases.length} official programmes: ${cases.filter((c) => c.syntax === 'PASS').length} syntax passes, ${cases.filter((c) => c.geometry === 'SUPPORTED').length} supported interpretations; all remaining diagnostics retained.`,
);
