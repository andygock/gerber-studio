import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Readable } from 'node:stream';
import gerberParser from 'gerber-parser';

// Probe a separately maintained parser on valid and malformed programs to document candidate behaviour; these observations are not evidence that the production parser supports the same syntax.
const cases = [
  { id: 'F001', input: readFileSync('tests/fixtures/gerber/f001-circle-flash.gbr', 'utf8') },
  { id: 'F006', input: readFileSync('tests/fixtures/gerber/f006-layer-inch-circle.gbr', 'utf8') },
  { id: 'UNKNOWN', input: '%FSLAX26Y26*%\n%MOMM*%\n%ZZ123*%\nM02*' },
  { id: 'MISSING_EOF', input: '%FSLAX26Y26*%\n%MOMM*%' },
  { id: 'TRANSFORM', input: '%FSLAX26Y26*%\n%MOMM*%\n%LMX*%\n%LR90*%\n%LS2*%\nM02*' },
  { id: 'BLOCK', input: '%FSLAX26Y26*%\n%MOMM*%\n%ABD11*%\n%AB*%\nM02*' },
];
const results: object[] = [];
for (const test of cases) {
  const parser = gerberParser({ filetype: 'gerber' }) as gerberParser.Parser & Readable;
  const warnings: unknown[] = [];
  parser.on('warning', (warning: unknown) => warnings.push(warning));
  const commands: unknown[] = [];
  parser.end(test.input);
  let error: string | null = null;
  try {
    for await (const command of parser) commands.push(command);
  } catch (caught) {
    error = String(caught);
  }
  results.push({ id: test.id, commands, warnings, error });
}
mkdirSync('artifacts/reference-audit', { recursive: true });
writeFileSync(
  resolve('artifacts/reference-audit/parser-audit.json'),
  JSON.stringify({ candidate: 'gerber-parser 4.2.7', results }, null, 2) + '\n',
);
console.log('Saved candidate syntax audit; findings are not production-parser support claims.');
