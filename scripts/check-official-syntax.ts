import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseGerber } from '@gerber-studio/gerber-parser';
import { pythonExecutable } from './python.js';

const archive = 'tests/fixtures/official/downloads/gerber-layer-format-test-files_en.zip';
const inventory = JSON.parse(readFileSync('tests/fixtures/official/inventory.json', 'utf8')) as {
  files: { name: string; sha256: string }[];
};
const expected = inventory.files.find((file) => file.name === archive.split('/').at(-1))?.sha256;
if (createHash('sha256').update(readFileSync(archive)).digest('hex') !== expected)
  throw new Error('Official archive checksum mismatch.');
const files = JSON.parse(
  execFileSync(
    pythonExecutable(process.cwd()),
    [
      '-c',
      'import json,zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n:z.read(n).decode("ascii") for n in z.namelist() if n.endswith(".gbr")}))',
      archive,
    ],
    { encoding: 'utf8', windowsHide: true },
  ),
) as Record<string, string>;
// This official subset checks tokenisation, diagnostics and source spans only; syntax acceptance does not
// imply interpreter geometry support.
const subset = ['A_drill_file.gbr', 'sample_macro.gbr', 'SMD_prim_20.gbr', 'SMD_prim_21.gbr'];
for (const name of subset) {
  const entry = Object.entries(files).find(([path]) => path.endsWith(`/${name}`));
  if (!entry) throw new Error(`Official fixture missing: ${name}`);
  const [, source] = entry;
  const result = parseGerber(source);
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
  if (errors.length) throw new Error(`${name}: ${JSON.stringify(errors)}`);
  for (const command of result.commands)
    if (source.slice(command.span.startOffset, command.span.endOffset) !== command.raw)
      throw new Error(`${name}: incorrect span.`);
  console.log(
    `PASS official ${name}: ${result.commands.length} syntax commands; geometry is not inferred.`,
  );
}
