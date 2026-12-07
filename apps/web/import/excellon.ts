import { type Exposure, type ProgressReporter, resolveExposures } from '@gerber-studio/geometry';
import type { GerberDiagnostic } from '@gerber-studio/gerber-parser';
import { gerberOptions } from './config';
import type { ImportInterpretation } from './contracts';

const numberWord = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const toolDefinition = new RegExp(`^T(\\d{1,4})C(${numberWord})$`);
const drillPosition = new RegExp(`^(?:X(${numberWord}))?(?:Y(${numberWord}))?$`);

export function hasExcellonHeader(source: string): boolean {
  return /^(?:[^\S\r\n]*(?:;[^\r\n]*)?\r?\n)*[^\S\r\n]*M48[^\S\r\n]*(?:;[^\r\n]*)?(?:\r?\n|$)/.test(
    source,
  );
}

export function interpretExcellon(
  source: string,
  onProgress?: ProgressReporter,
): ImportInterpretation {
  const diagnostics: GerberDiagnostic[] = [];
  const tools = new Map<number, number>();
  const exposures: Exposure[] = [];
  let sourceUnits: 'mm' | 'in' | null = null;
  let mmPerUnit = 1;
  let format: { whole: number; fractional: number } | undefined;
  let zeros: 'LZ' | 'TZ' | undefined;
  let allegro = false;
  let assumed = false;
  let phase: 'start' | 'header' | 'drill' | 'end' = 'start';
  let radius: number | undefined;
  let x: number | undefined;
  let y: number | undefined;
  let canRepeat = false;
  let lineNumber = 0;
  let commands = 0;

  const fail = (message: string): never => {
    throw new Error(`Line ${lineNumber}: ${message}`);
  };
  const setFormat = (whole: number, fractional: number) => {
    if (whole < 1 || whole > 6 || fractional < 1 || fractional > 6)
      fail('Unsupported Excellon coordinate format.');
    if (format && (format.whole !== whole || format.fractional !== fractional))
      fail('Conflicting Excellon coordinate formats.');
    format = { whole, fractional };
  };
  const coordinate = (word: string) => {
    if (word.includes('.')) return Number(word) * mmPerUnit;
    let digits = word.replace(/^[+-]/, '');
    if (!format && allegro && sourceUnits === 'in' && !zeros && digits.length === 7) {
      // This Allegro dialect leaves its coordinate format in the separate NC settings.
      setFormat(2, 5);
      assumed = true;
    }
    const active = format ?? fail('Fixed-point Excellon coordinates require a declared format.');
    const width = active.whole + active.fractional;
    if (digits.length > width || (!zeros && digits.length !== width))
      fail('Coordinate width disagrees with the Excellon format.');
    // Excellon names the zeros retained in the file.
    if (zeros === 'LZ') digits = digits.padEnd(width, '0');
    return ((word.startsWith('-') ? -1 : 1) * Number(digits) * mmPerUnit) / 10 ** active.fractional;
  };

  let geometry: ImportInterpretation['geometry'] = null;
  try {
    if (source.length > gerberOptions.maxSourceLength)
      throw new Error('Excellon source exceeds the configured length limit.');
    for (const raw of source.split(/\r?\n/)) {
      lineNumber++;
      const [command = '', comment = ''] = raw.trim().split(/;(.*)/s, 2);
      if (phase !== 'drill' && phase !== 'end' && !command.trim()) {
        const declared = /^\s*FILE_FORMAT\s*=\s*(\d+):(\d+)\s*$/.exec(comment);
        if (declared) setFormat(Number(declared[1]), Number(declared[2]));
        if (/^T\d+ Holesize .*\bMILS Quantity\s*=\s*\d+\s*$/i.test(comment)) allegro = true;
      }
      const line = command.replace(/[ \t]/g, '');
      if (!line) continue;
      if (++commands > gerberOptions.maxCommands) fail('Excellon command limit exceeded.');
      if (phase === 'start' && line === 'M48') {
        phase = 'header';
        continue;
      }
      if (phase === 'header') {
        const units = /^(INCH|METRIC)(?:,(LZ|TZ))?(?:,(0{1,6})\.(0{1,6}))?$/.exec(line);
        if (units) {
          if (sourceUnits) fail('Duplicate Excellon units declaration.');
          sourceUnits = units[1] === 'INCH' ? 'in' : 'mm';
          mmPerUnit = sourceUnits === 'in' ? 25.4 : 1;
          zeros = units[2] as typeof zeros;
          if (units[3] && units[4]) setFormat(units[3].length, units[4].length);
          continue;
        }
        const tool = toolDefinition.exec(line);
        if (tool) {
          const id = Number(tool[1]);
          const diameter = Number(tool[2]);
          if (id === 0 || !Number.isFinite(diameter) || diameter <= 0 || tools.has(id))
            fail('Invalid or duplicate Excellon tool definition.');
          tools.set(id, diameter);
          continue;
        }
        if (line === 'FMAT,2') continue;
        if (line === '%' || line === 'M95') {
          if (!sourceUnits || !tools.size) fail('Excellon header requires units and a tool table.');
          phase = 'drill';
          continue;
        }
      }
      if (phase === 'drill') {
        if (line === 'G90' || line === 'G05') continue;
        if (line === 'M30') {
          phase = 'end';
          continue;
        }
        if (/^T\d{1,4}$/.test(line)) {
          const id = Number(line.slice(1));
          const diameter = id === 0 ? undefined : (tools.get(id) ?? fail('Undefined drill tool.'));
          radius = diameter === undefined ? undefined : (diameter * mmPerUnit) / 2;
          canRepeat = false;
          continue;
        }
        const repeat = /^R(\d+)/.exec(line);
        const position = drillPosition.exec(repeat ? line.slice(repeat[0].length) : line);
        if (position && (position[1] || position[2])) {
          const bitRadius = radius ?? fail('Select a drill tool before specifying a position.');
          const nextX = position[1] === undefined ? undefined : coordinate(position[1]);
          const nextY = position[2] === undefined ? undefined : coordinate(position[2]);
          const count = repeat ? Number(repeat[1]) : 1;
          if (count < 1 || count > gerberOptions.maxExpandedExposures - exposures.length)
            fail('Excellon drill hit limit exceeded.');
          if (repeat && !canRepeat) fail('Repeat requires a preceding drill hit with this tool.');
          const baseX = (repeat ? x : (nextX ?? x)) ?? fail('Missing initial X coordinate.');
          const baseY = (repeat ? y : (nextY ?? y)) ?? fail('Missing initial Y coordinate.');
          const dx = repeat ? (nextX ?? 0) : 0;
          const dy = repeat ? (nextY ?? 0) : 0;
          for (let step = 1; step <= count; step++) {
            x = baseX + step * dx;
            y = baseY + step * dy;
            exposures.push({
              polarity: 'dark',
              shape: { kind: 'circle', centre: { x, y }, radius: bitRadius },
            });
          }
          canRepeat = true;
          continue;
        }
      }
      fail(`Unsupported or misplaced Excellon command "${line.slice(0, 80)}".`);
    }
    if (phase !== 'end' || !exposures.length)
      fail('Excellon drill data requires at least one drill hit and an M30 end command.');
    geometry = resolveExposures(exposures, gerberOptions.maxExpandedExposures, onProgress, {
      maxVertices: gerberOptions.maxGeometryVertices,
    });
    if (assumed)
      diagnostics.push({
        severity: 'warning',
        code: 'EXCELLON_ASSUMED_FORMAT',
        message: 'Interpreted full-width Allegro inch coordinates as 2:5.',
      });
  } catch (error) {
    diagnostics.push({
      severity: 'error',
      code: 'EXCELLON_IMPORT',
      message: error instanceof Error ? error.message : 'Unable to import Excellon drill data.',
    });
  }
  return {
    sourceFormat: 'excellon',
    sourceUnits,
    parseResult: null,
    diagnostics,
    geometry,
    fileAttributes: {},
    objects: [],
  };
}
