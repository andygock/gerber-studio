import type {
  CoordinateLexemes,
  GerberCommand,
  GerberDiagnostic,
  GerberParameter,
  GerberParser,
  MacroStatement,
  SourceSpan,
} from './index.js';

const decimal = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const decimalPattern = new RegExp(`^${decimal}$`);
const aperturePattern = new RegExp(
  `^ADD(\\d+)([A-Za-z_.$][A-Za-z0-9_.$]*)(?:,(${decimal}(?:X${decimal})*))?$`,
);
const knownG = new Set([1, 2, 3, 36, 37, 74, 75]);

/** Bounded syntax validation; expression evaluation remains in the interpreter. */
function expressionValid(expression: string): boolean {
  const tokens = expression.match(/\$0*[1-9]\d*|\d+(?:\.\d*)?|\.\d+|[()+\-xX/]/g) ?? [];
  if (tokens.join('') !== expression.replace(/[ \t\r\n]/g, '') || !tokens.length) return false;
  let operand = true;
  let depth = 0;
  for (const token of tokens) {
    if (operand) {
      if (token === '+' || token === '-') continue;
      if (token === '(') {
        if (++depth > 64) return false;
      } else if (/^(?:\$|\d|\.)/.test(token)) operand = false;
      else return false;
    } else if (token === ')') {
      if (--depth < 0) return false;
    } else if (['+', '-', 'x', 'X', '/'].includes(token)) operand = true;
    else return false;
  }
  return !operand && depth === 0;
}

function validAperture(template: string, modifiers: readonly string[]): boolean {
  const values = modifiers.map(Number);
  if (values.some((number) => !Number.isFinite(number))) return false;
  if (!['C', 'R', 'O', 'P'].includes(template)) return true;
  const count = values.length;
  if (template === 'C')
    return (
      count >= 1 && count <= 2 && (values[0] ?? 0) > 0 && (count === 1 || (values[1] ?? 0) > 0)
    );
  if (template === 'R' || template === 'O')
    return (
      count >= 2 &&
      count <= 3 &&
      (values[0] ?? 0) > 0 &&
      (values[1] ?? 0) > 0 &&
      (count === 2 || (values[2] ?? 0) > 0)
    );
  return (
    count >= 2 &&
    count <= 4 &&
    (values[0] ?? 0) > 0 &&
    Number.isInteger(values[1]) &&
    (values[1] ?? 0) >= 3 &&
    (values[1] ?? 0) <= 12 &&
    (count < 4 || (values[3] ?? 0) > 0)
  );
}

export const parseGerber: GerberParser = (source, options = {}) => {
  const limits = {
    source: options.maxSourceLength ?? 16_000_000,
    commands: options.maxCommands ?? 250_000,
    diagnostics: options.maxDiagnostics ?? 1000,
  };
  if (Object.values(limits).some((limit) => !Number.isSafeInteger(limit) || limit < 1))
    throw new RangeError('Parser resource limits must be positive safe integers.');
  if (source.length > limits.source)
    return {
      commands: [],
      diagnostics: [
        {
          severity: 'error',
          code: 'RESOURCE_LIMIT',
          message: `Source exceeds ${limits.source} characters/bytes.`,
        },
      ],
      sourceInfo: { encoding: 'ascii-compatible', length: source.length },
    };
  let text: string;
  if (typeof source === 'string') text = source;
  else {
    const chunks: string[] = [];
    for (let n = 0; n < source.length; n += 8192)
      chunks.push(String.fromCharCode(...source.subarray(n, n + 8192)));
    text = chunks.join('');
  }
  const commands: GerberCommand[] = [];
  const diagnostics: GerberDiagnostic[] = [];
  const lineStarts = [0];
  for (let n = 0; n < text.length; n++)
    if (text[n] === '\n' || (text[n] === '\r' && text[n + 1] !== '\n')) lineStarts.push(n + 1);
  const position = (offset: number) => {
    let low = 0;
    let high = lineStarts.length;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if ((lineStarts[mid] ?? 0) <= offset) low = mid;
      else high = mid;
    }
    return [low + 1, offset - (lineStarts[low] ?? 0) + 1] as const;
  };
  const span = (start: number, end: number): SourceSpan => {
    const [startLine, startColumn] = position(start);
    const [endLine, endColumn] = position(end);
    return { startOffset: start, endOffset: end, startLine, startColumn, endLine, endColumn };
  };
  const report = (
    code: string,
    message: string,
    location: SourceSpan,
    severity: GerberDiagnostic['severity'] = 'error',
  ) => {
    if (diagnostics.length < limits.diagnostics)
      diagnostics.push({ severity, code, message, span: location });
    else if (
      severity === 'error' &&
      !diagnostics.some((diagnostic) => diagnostic.severity === 'error')
    )
      diagnostics[diagnostics.length - 1] = { severity, code, message, span: location };
  };
  const unknown = (raw: string, location: SourceSpan) => {
    commands.push({ kind: 'unknown', geometryImpact: 'unknown', raw, span: location });
    report(
      'UNKNOWN_COMMAND',
      `Unrecognised command: ${raw}`,
      location,
      options.strict === false ? 'warning' : 'error',
    );
  };
  let offset = 0;
  let ended = false;
  let region = false;
  let block = 0;
  let repeat = false;
  let truncated = false;
  for (let n = 0; n < text.length; n++) {
    const code = text.charCodeAt(n);
    if (![9, 10, 13].includes(code) && (code < 32 || code > 126)) {
      report('INVALID_ENCODING', 'Gerber input must be ASCII-compatible.', span(n, n + 1));
      break;
    }
  }
  const parseParameter = (
    value: string,
    raw: string,
    location: SourceSpan,
    blockSpan: SourceSpan,
  ) => {
    let parameter: GerberParameter | undefined;
    const fs = value.match(/^FS([LT])([AI])X([1-6])([0-6])Y([1-6])([0-6])$/);
    const ad = value.match(aperturePattern);
    const advanced = value.match(/^(AB|SR|LM|LR|LS|TF|TA|TO|TD)(.*)$/);
    if (fs) {
      parameter = {
        code: 'FS',
        zeroSuppression: fs[1] === 'L' ? 'leading' : 'trailing',
        notation: fs[2] === 'A' ? 'absolute' : 'incremental',
        x: [Number(fs[3]), Number(fs[4])],
        y: [Number(fs[5]), Number(fs[6])],
      };
      if (fs[1] !== 'L' || fs[2] !== 'A' || fs[4] !== '6' || fs[6] !== '6')
        report(
          'LEGACY_FORMAT',
          'Compatibility format; current 2026.05 uses leading-zero absolute coordinates with six decimal places.',
          location,
          'warning',
        );
    } else if (value === 'MOMM' || value === 'MOIN')
      parameter = { code: 'MO', units: value === 'MOMM' ? 'mm' : 'in' };
    else if (ad) {
      const aperture = ad[1] ?? '';
      const template = ad[2] ?? '';
      const modifiers = ad[3]?.split('X') ?? [];
      if (
        Number(aperture) < 10 ||
        Number(aperture) > 2147483647 ||
        !validAperture(template, modifiers)
      )
        report(
          'INVALID_APERTURE',
          'Invalid aperture identifier, modifier count or dimensions.',
          location,
        );
      parameter = { code: 'AD', aperture, template, modifiers };
    } else if (value.startsWith('AD'))
      report('INVALID_APERTURE', 'Malformed AD decimal syntax.', location);
    else if (value === 'LPD' || value === 'LPC')
      parameter = { code: 'LP', polarity: value === 'LPD' ? 'dark' : 'clear' };
    else if (advanced) {
      const code = advanced[1] as 'AB' | 'SR' | 'LM' | 'LR' | 'LS' | 'TF' | 'TA' | 'TO' | 'TD';
      const body = advanced[2] ?? '';
      let valid = true;
      if (code === 'LM') valid = /^(?:N|X|Y|XY)$/.test(body);
      else if (code === 'LR' || code === 'LS')
        valid =
          decimalPattern.test(body) &&
          Number.isFinite(Number(body)) &&
          (code !== 'LS' || Number(body) > 0);
      else if (code === 'AB') {
        valid =
          body === ''
            ? block > 0
            : /^D\d+$/.test(body) &&
              Number(body.slice(1)) >= 10 &&
              Number(body.slice(1)) <= 2147483647 &&
              block < 16 &&
              !region;
        if (valid) block += body === '' ? -1 : 1;
      } else if (code === 'SR') {
        const sr = body.match(new RegExp(`^X([1-9]\\d*)Y([1-9]\\d*)I(${decimal})J(${decimal})$`));
        valid =
          body === ''
            ? repeat
            : !!sr &&
              !repeat &&
              block === 0 &&
              !region &&
              Number.isFinite(Number(sr[3])) &&
              Number.isFinite(Number(sr[4])) &&
              Number(sr[3]) >= 0 &&
              Number(sr[4]) >= 0 &&
              Number.isSafeInteger(Number(sr[1])) &&
              Number.isSafeInteger(Number(sr[2]));
        repeat = body !== '';
      } else valid = (code === 'TD' && body === '') || /^[.A-Za-z_$][^*%]*$/.test(body);
      if (!valid) report('INVALID_PARAMETER', `Invalid ${code} syntax/state.`, location);
      const fields = body.split(',');
      if (code === 'AB')
        parameter = {
          code,
          body,
          action: body === '' ? 'close' : 'open',
          aperture: body === '' ? null : body.slice(1),
        };
      else if (code === 'SR') {
        const match = body.match(
          new RegExp(`^X([1-9]\\d*)Y([1-9]\\d*)I(${decimal})J(${decimal})$`),
        );
        parameter = {
          code,
          body,
          repeat: match
            ? {
                xCount: Number(match[1]),
                yCount: Number(match[2]),
                xStep: match[3] ?? '',
                yStep: match[4] ?? '',
              }
            : null,
        };
      } else if (code === 'LM') parameter = { code, body, mirror: body as 'N' | 'X' | 'Y' | 'XY' };
      else if (code === 'LR' || code === 'LS') parameter = { code, body, value: Number(body) };
      else parameter = { code, body, name: fields[0] ?? '', fields: fields.slice(1) };
    }
    if (region)
      report('INVALID_REGION', 'Parameter commands are forbidden inside a region.', location);
    if ((block || repeat) && (parameter?.code === 'FS' || parameter?.code === 'MO'))
      report('INVALID_PARAMETER', 'FS/MO cannot change within blocks.', location);
    if (parameter) commands.push({ kind: 'parameter', raw, span: location, blockSpan, parameter });
    else unknown(raw, location);
  };
  const parseMacro = (body: string, start: number, raw: string, location: SourceSpan) => {
    const first = body.indexOf('*');
    const name = body.slice(2, first).trim();
    const statements: MacroStatement[] = [];
    if (!/^[A-Za-z_.$][A-Za-z0-9_.$]*$/.test(name))
      report('INVALID_MACRO', 'Invalid macro name.', location);
    let cursor = first + 1;
    while (cursor < body.length) {
      while (/[\r\n\t ]/.test(body[cursor] ?? '') && cursor < body.length) cursor++;
      if (cursor >= body.length) break;
      if (statements.length >= limits.commands || diagnostics.length >= limits.diagnostics) {
        truncated = true;
        break;
      }
      const end = body.indexOf('*', cursor);
      if (end < 0) {
        report('INVALID_MACRO', 'Macro statement terminator missing.', location);
        break;
      }
      const value = body.slice(cursor, end);
      const rawStatement = body.slice(cursor, end + 1);
      const statementSpan = span(start + 1 + cursor, start + 1 + end + 1);
      const assignment = value.match(/^\$(0*[1-9]\d*)\s*=([\s\S]*)$/);
      const primitive = value.match(/^(\d+)\s*,([\s\S]*)$/);
      if (/^0/.test(value))
        statements.push({
          kind: 'comment',
          text: value.slice(1).trimStart(),
          raw: rawStatement,
          span: statementSpan,
        });
      else if (assignment) {
        const expression = assignment[2] ?? '';
        if (!expressionValid(expression))
          report('INVALID_EXPRESSION', 'Malformed macro expression.', statementSpan);
        statements.push({
          kind: 'assignment',
          variable: assignment[1] ?? '',
          expression,
          raw: rawStatement,
          span: statementSpan,
        });
      } else if (primitive) {
        const expressions = (primitive[2] ?? '').split(',');
        if (expressions.some((expression) => !expressionValid(expression)))
          report('INVALID_EXPRESSION', 'Malformed macro primitive expression.', statementSpan);
        statements.push({
          kind: 'primitive',
          code: primitive[1] ?? '',
          expressions,
          raw: rawStatement,
          span: statementSpan,
        });
      } else report('INVALID_MACRO', 'Malformed macro statement.', statementSpan);
      cursor = end + 1;
    }
    if (!statements.length) report('INVALID_MACRO', 'Macro body cannot be empty.', location);
    commands.push({
      kind: 'parameter',
      raw,
      span: location,
      blockSpan: location,
      parameter: { code: 'AM', name, statements },
    });
  };
  while (offset < text.length) {
    if (
      truncated ||
      commands.length >= limits.commands ||
      diagnostics.length >= limits.diagnostics
    ) {
      // Reserve the last diagnostic for an error so a warning flood cannot appear successful.
      if (diagnostics.length >= limits.diagnostics) diagnostics.pop();
      report(
        'RESOURCE_LIMIT',
        'Command or diagnostic limit reached; input is incomplete.',
        span(offset, text.length),
      );
      break;
    }
    if (/[\r\n\t ]/.test(text[offset] ?? '')) {
      offset++;
      continue;
    }
    const start = offset;
    const extended = text[offset] === '%';
    const end = text.indexOf(extended ? '%' : '*', offset + (extended ? 1 : 0));
    if (end < 0) {
      unknown(text.slice(start), span(start, text.length));
      report('UNTERMINATED_COMMAND', 'Command terminator missing.', span(start, text.length));
      break;
    }
    offset = end + 1;
    const raw = text.slice(start, offset);
    const location = span(start, offset);
    if (ended) report('AFTER_EOF', 'Command after M02.', location);
    if (extended) {
      const body = text.slice(start + 1, end);
      if (!body.trimEnd().endsWith('*')) {
        report('INVALID_PARAMETER', 'Extended parameter must end with *%.', location);
        unknown(raw, location);
        continue;
      }
      if (body.startsWith('AM')) {
        parseMacro(body, start, raw, location);
        continue;
      }
      let cursor = 0;
      const single = body.indexOf('*') === body.lastIndexOf('*');
      while (cursor < body.length) {
        while (/[\r\n\t ]/.test(body[cursor] ?? '') && cursor < body.length) cursor++;
        if (cursor >= body.length) break;
        if (commands.length >= limits.commands || diagnostics.length >= limits.diagnostics) {
          truncated = true;
          break;
        }
        const terminator = body.indexOf('*', cursor);
        if (terminator < 0) break;
        const value = body.slice(cursor, terminator);
        const commandSpan = single
          ? location
          : span(start + 1 + cursor, start + 1 + terminator + 1);
        parseParameter(
          value,
          single ? raw : body.slice(cursor, terminator + 1),
          commandSpan,
          location,
        );
        cursor = terminator + 1;
      }
    } else {
      const value = raw.slice(0, -1);
      if (/^G0?4/.test(value))
        commands.push({
          kind: 'comment',
          text: value.replace(/^G0?4\s?/, ''),
          raw,
          span: location,
        });
      else if (value === 'M02') {
        commands.push({ kind: 'end', code: 'M02', raw, span: location });
        ended = true;
      } else {
        const fields = Array.from(value.matchAll(/([XYIJDG])([+-]?\d+)/g));
        if (!fields.length || fields.map((field) => field[0]).join('') !== value) {
          unknown(raw, location);
          continue;
        }
        const coordinates: { x?: string; y?: string; i?: string; j?: string } = {};
        const gCodes: string[] = [];
        let dCode: string | undefined;
        const seen = new Set<string>();
        let rank = -1;
        for (const field of fields) {
          const key = field[1] ?? '';
          const number = field[2] ?? '';
          const nextRank = key === 'G' ? 0 : 'XYIJD'.indexOf(key) + 1;
          if (nextRank < rank)
            report('FIELD_ORDER', 'Expected G, X, Y, I, J, D field order.', location);
          rank = nextRank;
          if (seen.has(key) && key !== 'G')
            report('DUPLICATE_FIELD', `Duplicate ${key} field.`, location);
          seen.add(key);
          if (key === 'G') {
            if (!/^\d+$/.test(number) || !knownG.has(Number(number)))
              report('UNSUPPORTED_G_CODE', `Unsupported G${number}.`, location);
            gCodes.push(number);
            if (Number(number) === 36) {
              if (region) report('INVALID_REGION', 'Nested G36.', location);
              region = true;
            }
            if (Number(number) === 37) {
              if (!region) report('INVALID_REGION', 'G37 without G36.', location);
              region = false;
            }
          } else if (key === 'D') {
            if (
              !/^\d+$/.test(number) ||
              Number(number) === 0 ||
              (Number(number) > 3 && Number(number) < 10) ||
              Number(number) > 2147483647
            )
              report('INVALID_D_CODE', `Invalid D${number}.`, location);
            dCode = number;
          } else coordinates[key.toLowerCase() as keyof CoordinateLexemes] = number;
        }
        if (
          (coordinates.i !== undefined || coordinates.j !== undefined) &&
          dCode !== undefined &&
          Number(dCode) !== 1
        )
          report(
            'INVALID_ARC_OFFSETS',
            'I/J offsets are only valid on D01 interpolation.',
            location,
          );
        if (dCode !== undefined && Number(dCode) >= 10 && Object.keys(coordinates).length)
          report('INVALID_SELECTION', 'Aperture selection cannot contain coordinates.', location);
        commands.push({
          kind: 'operation',
          raw,
          span: location,
          coordinates,
          gCodes,
          ...(dCode === undefined ? {} : { dCode }),
        });
      }
    }
  }
  if (truncated) {
    if (diagnostics.length >= limits.diagnostics) diagnostics.pop();
    report(
      'RESOURCE_LIMIT',
      'Extended block exceeds command/diagnostic limits; input is incomplete.',
      span(offset, text.length),
    );
  }
  if (!ended) report('MISSING_EOF', 'Missing mandatory M02.', span(text.length, text.length));
  if (region || block || repeat)
    report(
      'UNCLOSED_BLOCK',
      'Region, aperture block or repeat was not closed.',
      span(text.length, text.length),
    );
  return {
    commands,
    diagnostics,
    sourceInfo: { encoding: 'ascii-compatible', length: text.length },
  };
};
