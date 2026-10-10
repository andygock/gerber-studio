import { type GerberCommand, parseGerber } from '@gerber-studio/gerber-parser';

const source = '%FSLAX26Y26*%\n%MOMM*%\n%ADD10C,2*%\nD10*\nX05000000Y04000000D03*\nM02*';
const result = parseGerber(source);
const commands: readonly GerberCommand[] = result.commands;
if (result.diagnostics.length || commands.length !== 6) throw new Error('Consumer parse failed.');
for (const command of commands)
  if (source.slice(command.span.startOffset, command.span.endOffset) !== command.raw)
    throw new Error('Source span failed.');
const unknown = parseGerber('%ZZunknown*%M02*', { strict: false });
if (unknown.commands[0]?.kind !== 'unknown' || unknown.diagnostics[0]?.code !== 'UNKNOWN_COMMAND')
  throw new Error('Lossless unknown handling failed.');
parseGerber('invalid*');
if (JSON.stringify(parseGerber(source)) !== JSON.stringify(result))
  throw new Error('Parser state leakage.');
console.log(`PASS: independent parser consumer, ${commands.length} commands.`);
