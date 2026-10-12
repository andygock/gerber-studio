import { type GerberCommand, parseGerber } from '@gerber-studio/gerber-parser';

const source = '%FSLAX26Y26*%\n%MOMM*%\n%ADD10C,2*%\nD10*\nX05000000Y04000000D03*\nM02*';
const result = parseGerber(source);
const commands: readonly GerberCommand[] = result.commands;
if (result.diagnostics.length || commands.length !== 6) throw new Error('Consumer parse failed.');
// The public span contract uses half-open offsets into the exact source string, so slicing must reproduce each raw token; this example checks a portable API guarantee rather than interpreter geometry.
for (const command of commands)
  if (source.slice(command.span.startOffset, command.span.endOffset) !== command.raw)
    throw new Error('Source span failed.');
const unknown = parseGerber('%ZZunknown*%M02*', { strict: false });
if (unknown.commands[0]?.kind !== 'unknown' || unknown.diagnostics[0]?.code !== 'UNKNOWN_COMMAND')
  throw new Error('Lossless unknown handling failed.');
parseGerber('invalid*');
const leading = parseGerber(`*\n${source}`);
if (
  leading.commands[0]?.raw !== '*' ||
  leading.diagnostics[0]?.severity !== 'warning' ||
  leading.diagnostics.some((diagnostic) => diagnostic.severity === 'error') ||
  parseGerber(`*\n${source}`, { allowLegacySyntax: false }).diagnostics[0]?.severity !== 'error'
)
  throw new Error('Leading empty-command compatibility failed.');
if (JSON.stringify(parseGerber(source)) !== JSON.stringify(result))
  throw new Error('Parser state leakage.');
const reordered = parseGerber('Y04000000X05000000D03*M02*');
const reorderedOperation = reordered.commands[0];
if (
  reorderedOperation?.kind !== 'operation' ||
  reorderedOperation.coordinates.x !== '05000000' ||
  reorderedOperation.coordinates.y !== '04000000' ||
  reordered.diagnostics[0]?.severity !== 'warning' ||
  parseGerber('Y04000000X05000000D03*M02*', { allowLegacySyntax: false }).diagnostics[0]
    ?.severity !== 'error'
)
  throw new Error('Coordinate field-order compatibility failed.');
console.log(`PASS: independent parser consumer, ${commands.length} commands.`);
