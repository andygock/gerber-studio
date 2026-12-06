import { standardAttributeScope } from './attribute-names.js';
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
const knownG = new Set([1, 2, 3, 36, 37, 54, 55, 70, 71, 74, 75, 90, 91]);
const knownParameters = new Set(
  'AB AD AM AS FS IC IN IP IR LM LN LP LR LS MI MO OF SF SR TA TD TF TO'.split(' '),
);

/** Bounded syntax validation; expression evaluation remains in the interpreter. */
function expressionValid(expression: string, legacy: boolean): boolean {
  const tokens = expression.match(/\$0*[1-9]\d*|\d+(?:\.\d*)?|\.\d+|[()+\-xX/]/g) ?? [];
  if (tokens.join('') !== expression.replace(/[ \t\r\n]/g, '') || !tokens.length) return false;
  let operand = true;
  let canSign = true;
  let depth = 0;
  for (const token of tokens) {
    if (/^[\d.]/.test(token) && !Number.isFinite(Number(token))) return false;
    if (!legacy && token.startsWith('$') && Number(token.slice(1)) > 2147483647) return false;
    if (operand) {
      if (token === '+' || token === '-') {
        if (!legacy && !canSign) return false;
        canSign = false;
        continue;
      }
      if (token === '(') {
        if (++depth > 64) return false;
        canSign = true;
      } else if (/^(?:\$|\d|\.)/.test(token)) operand = false;
      else return false;
    } else if (token === ')') {
      if (--depth < 0) return false;
    } else if (['+', '-', 'x', 'X', '/'].includes(token)) {
      operand = true;
      canSign = false;
    } else return false;
  }
  return !operand && depth === 0;
}

// Validate even unused templates. An expression for the outline vertex count
// can only be checked against the actual modifiers when AD binds its variables.
function validPrimitive(code: number, fields: readonly string[]) {
  const n = fields.length;
  switch (code) {
    case 1:
      return n === 4 || n === 5;
    case 20:
      return n === 7;
    case 21:
    case 5:
    case 7:
      return n === 6;
    case 4: {
      const vertices = (n - 5) / 2;
      const count = fields[1] ?? '';
      return (
        Number.isInteger(vertices) &&
        vertices >= 3 &&
        vertices <= 5000 &&
        (!decimalPattern.test(count) || Number(count) === vertices)
      );
    }
    default:
      return false;
  }
}

function validAperture(template: string, modifiers: readonly string[], legacy: boolean): boolean {
  const values = modifiers.map(Number);
  if (values.some((number) => !Number.isFinite(number))) return false;
  if (!['C', 'R', 'O', 'P'].includes(template)) return true;
  const count = values.length;
  if (template === 'C')
    return (
      count >= 1 &&
      count <= (legacy ? 3 : 2) &&
      (values[0] ?? 0) >= 0 &&
      values.slice(1).every((v) => (legacy ? v >= 0 : v > 0))
    );
  if (template === 'R' || template === 'O')
    return (
      count >= 2 &&
      count <= (legacy ? 4 : 3) &&
      (values[0] ?? 0) > 0 &&
      (values[1] ?? 0) > 0 &&
      values.slice(2).every((v) => (legacy ? v >= 0 : v > 0))
    );
  return (
    count >= 2 &&
    count <= (legacy ? 5 : 4) &&
    (values[0] ?? 0) > 0 &&
    Number.isInteger(values[1]) &&
    (values[1] ?? 0) >= 3 &&
    (values[1] ?? 0) <= 12 &&
    values.slice(3).every((v) => (legacy ? v >= 0 : v > 0))
  );
}

// Parse within explicit resource budgets; recognising a command does not establish geometry support.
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
          message: `Gerber source length is ${source.length} ${typeof source === 'string' ? 'UTF-16 code units' : 'bytes'} (limit ${limits.source}). Parsing did not start.`,
        },
      ],
      sourceInfo: { encoding: 'ascii-compatible', length: source.length },
    };
  let text: string;
  if (typeof source === 'string') text = source;
  else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(source);
    } catch {
      return {
        commands: [],
        diagnostics: [
          { severity: 'error', code: 'INVALID_ENCODING', message: 'Invalid UTF-8 source.' },
        ],
        sourceInfo: { encoding: 'ascii-compatible', length: source.length },
      };
    }
  }
  const commands: GerberCommand[] = [];
  const diagnostics: GerberDiagnostic[] = [];
  // SourceSpan offsets/columns index the original JavaScript string in UTF-16 code units; CRLF is one line
  // break and bare CR is also accepted.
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
  // Keep diagnostics bounded, but replace the final warning with a first error so a capped warning stream
  // cannot look successful.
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
  // Preserve unrecognised text as an AST node; strict:false changes only its diagnostic severity, never its
  // geometry-impact classification.
  const unknown = (raw: string, location: SourceSpan, code = 'UNKNOWN_COMMAND') => {
    commands.push({ kind: 'unknown', geometryImpact: 'unknown', raw, span: location });
    report(
      code,
      `Unrecognised command: ${raw}`,
      location,
      options.strict === false ? 'warning' : 'error',
    );
  };
  const legacy = options.allowLegacySyntax !== false;
  const compatibility = (message: string, location: SourceSpan) =>
    report('LEGACY_SYNTAX', message, location, legacy ? 'warning' : 'error');
  let offset = 0;
  let ended = false;
  let region = false;
  let regionHasMove = false;
  let block = 0;
  let repeat = false;
  let stoppedAtLimit = false;
  const checkBudget = (start: number, count = commands.length, unit = 'Gerber commands') => {
    if (count < limits.commands && diagnostics.length < limits.diagnostics) return false;
    const reasons: string[] = [];
    if (count >= limits.commands)
      reasons.push(`Parsed ${count} ${unit} (limit ${limits.commands}).`);
    if (diagnostics.length >= limits.diagnostics) {
      const errors = diagnostics.filter(({ severity }) => severity === 'error').length;
      const warnings = diagnostics.filter(({ severity }) => severity === 'warning').length;
      reasons.push(
        `Recorded ${diagnostics.length} parser diagnostics (limit ${limits.diagnostics}, error count ${errors}, warning count ${warnings}).`,
      );
      // Reserve a slot for the limit error while retaining the location and kind of the displaced diagnostic.
      const last = diagnostics.pop();
      if (last?.span)
        reasons.push(
          `Last recorded diagnostic was ${last.code} at line ${last.span.startLine}, column ${last.span.startColumn}.`,
        );
    }
    report(
      'RESOURCE_LIMIT',
      `${reasons.join(' ')} Parsing stopped here. The remaining input was not parsed.`,
      span(start, start),
    );
    stoppedAtLimit = true;
    return true;
  };
  let wordStart = 0;
  let stringField = false;
  for (let n = 0; n < text.length; n++) {
    const code = text.charCodeAt(n);
    if (code === 42 || code === 37) {
      wordStart = n + 1;
      stringField = false;
    }
    if (code >= 128) {
      stringField ||= /^\s*(?:G04|T[FAO][^,]*,|IN|LN|0\s)/.test(text.slice(wordStart, n));
      if (stringField && (code < 0xd800 || code > 0xdfff)) continue;
      if (stringField && (text.codePointAt(n) ?? 0) > 0xffff) {
        n++;
        continue;
      }
    }
    if (![9, 10, 13].includes(code) && (code < 32 || code > 126)) {
      report('INVALID_ENCODING', 'Gerber input must be ASCII-compatible.', span(n, n + 1));
      break;
    }
  }
  const decodeString = (value: string, location: SourceSpan) => {
    if (!legacy && /\\(?!u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8})/.test(value))
      report('INVALID_ESCAPE', 'A literal backslash requires a Unicode escape.', location);
    return value.replace(/\\(?:u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8}))/g, (raw, short, long) => {
      const code = Number.parseInt(short ?? long, 16);
      if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        if (!legacy) report('INVALID_ESCAPE', 'Invalid Unicode scalar value.', location);
        return raw;
      }
      return String.fromCodePoint(code);
    });
  };
  const parseParameter = (
    value: string,
    raw: string,
    location: SourceSpan,
    blockSpan: SourceSpan,
  ) => {
    value = value.replace(/,[\r\n]+/g, ',');
    if (!value) {
      report('INVALID_PARAMETER', 'Empty extended Gerber command.', location);
      return;
    }
    let parameter: GerberParameter | undefined;
    let historicalIdentity = false;
    const fs = value.match(/^FS([LTD])([AI])(?:N\d+)?X([1-6])([0-6])Y([1-6])([0-6])$/);
    const ad = value.match(aperturePattern);
    const advanced = value.match(/^(AB|SR|LM|LR|LS|TF|TA|TO|TD)(.*)$/);
    if (fs) {
      parameter = {
        code: 'FS',
        zeroSuppression: fs[1] === 'L' ? 'leading' : fs[1] === 'T' ? 'trailing' : 'none',
        notation: fs[2] === 'A' ? 'absolute' : 'incremental',
        x: [Number(fs[3]), Number(fs[4])],
        y: [Number(fs[5]), Number(fs[6])],
      };
      if (fs[3] !== fs[5] || fs[4] !== fs[6])
        compatibility('X and Y coordinate formats must match.', location);
      if (fs[1] !== 'L' || fs[2] !== 'A' || fs[4] !== '6' || fs[6] !== '6')
        report(
          'LEGACY_FORMAT',
          'Compatibility format; current 2026.05 uses leading-zero absolute coordinates with six decimal places.',
          location,
          legacy ? 'warning' : 'error',
        );
      if (fs[1] === 'D' || /N\d/.test(value))
        compatibility('Historical explicit/no-suppression format or sequence metadata.', location);
    } else if (value === 'ICAS') {
      parameter = { code: 'IC', marker: 'AS' };
      compatibility('Known inert ICAS exporter marker; invalid in current Gerber.', location);
    } else if (/^AS(?:AXBY|AYBX)$/.test(value)) {
      parameter = { code: 'AS', axes: value.slice(2) as 'AXBY' | 'AYBX' };
    } else if (/^(IN|LN)/.test(value)) {
      parameter = { code: value.slice(0, 2) as 'IN' | 'LN', name: value.slice(2) };
    } else if (/^IP(?:POS|NEG)$/.test(value)) {
      parameter = { code: 'IP', polarity: value === 'IPNEG' ? 'negative' : 'positive' };
    } else if (/^IR(?:0|90|180|270)$/.test(value)) {
      parameter = { code: 'IR', rotation: Number(value.slice(2)) as 0 | 90 | 180 | 270 };
    } else if (/^MI(?:A[01])?(?:B[01])?$/.test(value)) {
      parameter = { code: 'MI', a: /A1/.test(value), b: /B1/.test(value) };
    } else if (/^(?:SF|OF)/.test(value)) {
      const match = value.match(new RegExp(`^(SF|OF)(?:A(${decimal}))?(?:B(${decimal}))?$`));
      if (match) {
        const code = match[1] as 'SF' | 'OF';
        const a = Number(match[2] ?? (code === 'SF' ? 1 : 0)),
          b = Number(match[3] ?? (code === 'SF' ? 1 : 0));
        const valid =
          code === 'SF'
            ? [a, b].every((v) => v >= 0.0001 && v <= 999.99999)
            : [a, b].every((v) => Number.isFinite(v) && Math.abs(v) <= 99999.99999);
        if (!valid || [match[2], match[3]].some((v) => v && (v.split('.')[1]?.length ?? 0) > 5))
          report('INVALID_PARAMETER', `Invalid ${code} range/precision.`, location);
        parameter = { code, a, b };
      }
    } else if (value === 'MOMM' || value === 'MOIN')
      parameter = { code: 'MO', units: value === 'MOMM' ? 'mm' : 'in' };
    else if (ad) {
      const aperture = ad[1] ?? '';
      const template = ad[2] ?? '';
      if (!legacy && !/^\.?[A-Za-z_$][A-Za-z_0-9]*$/.test(template))
        report('INVALID_APERTURE', 'Invalid aperture template name.', location);
      const modifiers = ad[3]?.split('X') ?? [];
      if (
        Number(aperture) < 10 ||
        Number(aperture) > 2147483647 ||
        !validAperture(template, modifiers, legacy)
      )
        report(
          'INVALID_APERTURE',
          'Invalid aperture identifier, modifier count or dimensions.',
          location,
        );
      parameter = { code: 'AD', aperture, template, modifiers };
      const modernCount = template === 'C' ? 2 : template === 'P' ? 4 : 3;
      if (['C', 'R', 'O', 'P'].includes(template) && modifiers.length > modernCount)
        compatibility('Deprecated rectangular hole.', location);
    } else if (value === 'LPD' || value === 'LPC')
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
        const sr = body.match(
          new RegExp(`^X(0*[1-9]\\d*)Y(0*[1-9]\\d*)I(${decimal})J(${decimal})$`),
        );
        valid =
          body === ''
            ? block === 0 && (repeat || legacy)
            : !!sr &&
              (!repeat || legacy) &&
              block === 0 &&
              !region &&
              Number.isFinite(Number(sr[3])) &&
              Number.isFinite(Number(sr[4])) &&
              Number(sr[3]) >= 0 &&
              Number(sr[4]) >= 0 &&
              Number(sr[1]) <= 2147483647 &&
              Number(sr[2]) <= 2147483647 &&
              Number.isSafeInteger(Number(sr[1])) &&
              Number.isSafeInteger(Number(sr[2]));
        const identityRepeat =
          legacy &&
          !!sr &&
          Number(sr[3]) === 0 &&
          Number(sr[4]) === 0 &&
          Number(sr[1]) === 1 &&
          Number(sr[2]) === 1;
        if (identityRepeat) {
          // A following explicit close disambiguates a legal single-copy block.
          // Otherwise the old zero-step spelling closes or resets repetition.
          const next = /%[\r\n]*SR(\*[\r\n]*%)?/g;
          next.lastIndex = location.endOffset;
          historicalIdentity = repeat || !next.exec(text)?.[1];
        }
        if ((repeat && body !== '') || historicalIdentity || (!repeat && body === ''))
          compatibility('Historical SR close/restart or identity header.', location);
        repeat = body !== '' && !historicalIdentity;
      } else {
        const comma = body.indexOf(',');
        const name = comma === -1 ? body : body.slice(0, comma);
        const scope = standardAttributeScope(name);
        valid =
          (code === 'TD' && body === '') ||
          ((code !== 'TD' || comma === -1) &&
            /^\.?[A-Za-z_$][A-Za-z_0-9]*$/.test(name) &&
            (legacy ||
              !name.startsWith('.') ||
              (scope !== undefined && (code === 'TD' || code === scope))) &&
            (legacy || code !== 'TO' || name !== '.C' || comma !== -1));
      }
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
          new RegExp(`^X(0*[1-9]\\d*)Y(0*[1-9]\\d*)I(${decimal})J(${decimal})$`),
        );
        parameter = {
          code,
          body,
          ...(historicalIdentity ? { legacyIdentity: true as const } : {}),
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
      else
        parameter = {
          code,
          body,
          name: fields[0] ?? '',
          fields: fields.slice(1).map((field) => decodeString(field, location)),
        };
    }
    if (region && parameter)
      report('INVALID_REGION', 'Parameter commands are forbidden inside a region.', location);
    if ((block || repeat) && (parameter?.code === 'FS' || parameter?.code === 'MO'))
      report('INVALID_PARAMETER', 'FS/MO cannot change within blocks.', location);
    if (parameter && ['AS', 'IN', 'LN', 'IP', 'IR', 'MI', 'SF', 'OF'].includes(parameter.code))
      compatibility(`Deprecated ${parameter.code} parameter.`, location);
    if (parameter) commands.push({ kind: 'parameter', raw, span: location, blockSpan, parameter });
    else {
      const code = value.slice(0, 2).toUpperCase();
      if (knownParameters.has(code))
        report(
          code === 'AD' ? 'INVALID_APERTURE' : 'INVALID_PARAMETER',
          `Malformed ${code} parameter.`,
          location,
        );
      else unknown(raw, location);
    }
  };
  const macroNames = new Set<string>();
  const parseMacro = (body: string, start: number, raw: string, location: SourceSpan) => {
    const first = body.indexOf('*');
    const name = body.slice(2, first).trim();
    if (!legacy && !/^\.?[A-Za-z_$][A-Za-z_0-9]*$/.test(name))
      report('INVALID_MACRO', 'Invalid macro name.', location);
    if (region)
      report('INVALID_REGION', 'Macro definitions are forbidden inside regions.', location);
    if (['C', 'R', 'O', 'P'].includes(name))
      report('INVALID_APERTURE', 'Macro name shadows a standard aperture.', location);
    if (!legacy && (macroNames.has(name) || name !== body.slice(2, first)))
      report('INVALID_MACRO', 'Duplicate or malformed macro name.', location);
    macroNames.add(name);
    const assigned = new Set<number>();
    const statements: MacroStatement[] = [];
    const budgetUnit = `statements in aperture macro "${name}"`;
    if (!/^[A-Za-z_.$][A-Za-z0-9_.$]*$/.test(name))
      report('INVALID_MACRO', 'Invalid macro name.', location);
    let cursor = first + 1;
    while (cursor < body.length) {
      while (/[\r\n\t ]/.test(body[cursor] ?? '') && cursor < body.length) cursor++;
      if (cursor >= body.length) break;
      if (checkBudget(start + 1 + cursor, statements.length, budgetUnit)) break;
      const end = body.indexOf('*', cursor);
      if (end < 0) {
        report('INVALID_MACRO', 'Macro statement terminator missing.', location);
        break;
      }
      const word = body.slice(cursor, end);
      // A primitive-zero comment is single-line even after a comma.
      const value = !legacy && word.startsWith('0') ? word : word.replace(/,[\r\n]+/g, ',');
      const rawStatement = body.slice(cursor, end + 1);
      // Macro statement spans point into the original source, excluding the enclosing parameter delimiters.
      const statementSpan = span(start + 1 + cursor, start + 1 + end + 1);
      if (!legacy && (value.startsWith('0') ? !/^0 [^\r\n]*$/.test(value) : /[\sX]/.test(value)))
        report(
          'INVALID_MACRO',
          'Invalid macro spacing, comment or multiplication sign.',
          statementSpan,
        );
      const assignment = value.match(/^\$(0*[1-9]\d*)\s*=([\s\S]*)$/);
      const primitive = value.match(/^(\d+)\s*,([\s\S]*)$/);
      if (/^0/.test(value))
        statements.push({
          kind: 'comment',
          text: decodeString(value.slice(1).trimStart(), statementSpan),
          raw: rawStatement,
          span: statementSpan,
        });
      else if (assignment) {
        const variable = Number(assignment[1]);
        if (!legacy && (assigned.has(variable) || variable > 2147483647))
          report('INVALID_MACRO', 'Repeated or oversized macro variable.', statementSpan);
        assigned.add(variable);
        const expression = assignment[2] ?? '';
        if (!expressionValid(expression, legacy))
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
        if (!legacy && !validPrimitive(Number(primitive[1]), expressions))
          report('INVALID_MACRO', 'Invalid primitive code or modifier count.', statementSpan);
        if (expressions.some((expression) => !expressionValid(expression, legacy)))
          report('INVALID_EXPRESSION', 'Malformed macro primitive expression.', statementSpan);
        if ([2, 6, 22].includes(Number(primitive[1])))
          compatibility(`Deprecated macro primitive ${primitive[1]}.`, statementSpan);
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
  const checkRegionWord = (value: string, location: SourceSpan) => {
    if (legacy || !region) return;
    if (!/^(?:G0[123]|G37|[XYIJ+\-0-9]*D0[12])$/.test(value))
      report(
        'INVALID_REGION',
        'Only plot commands, moves and draws are allowed before G37.',
        location,
      );
    if (!regionHasMove) {
      if (value.endsWith('D02')) regionHasMove = true;
      else report('INVALID_REGION', 'A region must start with D02.', location);
    }
  };
  while (!stoppedAtLimit && offset < text.length) {
    if (/[\r\n\t ]/.test(text[offset] ?? '')) {
      if (!legacy && (text[offset] === ' ' || text[offset] === '\t'))
        report('INVALID_WHITESPACE', 'Unexpected horizontal whitespace.', span(offset, offset + 1));
      offset++;
      continue;
    }
    if (checkBudget(offset)) break;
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
    if (
      !legacy &&
      (/[^\r\n*%,][\r\n]/.test(raw) || /[\t]/.test(raw) || (extended && /[%*][\r\n]* /.test(raw)))
    )
      report(
        'INVALID_WHITESPACE',
        'Line breaks follow *, % or comma. Spaces belong inside strings and fields.',
        location,
      );
    if (ended) report('AFTER_EOF', 'Command after M02.', location);
    if (raw === '*' && commands.length === 0) {
      compatibility('Ignored standalone leading *; empty command has no image effect.', location);
      commands.push({ kind: 'comment', text: '', raw, span: location });
      continue;
    }
    if (raw === '*') {
      report('INVALID_OPERATION', 'Empty Gerber command.', location);
      continue;
    }
    if (extended) {
      const body = text.slice(start + 1, end);
      if (!body.trimEnd().endsWith('*')) {
        report('INVALID_PARAMETER', 'Extended parameter must end with *%.', location);
        unknown(raw, location);
        continue;
      }
      const leading = body.match(/^[\r\n]*/)?.[0].length ?? 0;
      if (body.startsWith('AM', leading)) {
        parseMacro(body.slice(leading), start + leading, raw, location);
        continue;
      }
      let cursor = 0;
      const single = body.indexOf('*') === body.lastIndexOf('*');
      if (!legacy && !single)
        report(
          'INVALID_PARAMETER',
          'Separate extended commands require separate delimiters.',
          location,
        );
      while (cursor < body.length) {
        while (/[\r\n\t ]/.test(body[cursor] ?? '') && cursor < body.length) cursor++;
        if (cursor >= body.length) break;
        if (checkBudget(start + 1 + cursor)) break;
        const terminator = body.indexOf('*', cursor);
        if (terminator < 0) break;
        const value = body.slice(cursor, terminator);
        // A lone parameter uses the whole extended-command span; in a multi-parameter block each AST node
        // gets its own statement span and shares blockSpan.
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
      const originalValue = raw.slice(0, -1);
      const sequence = originalValue.match(/^N\d+/i);
      const value = originalValue.replace(/^N\d+/i, '').toUpperCase();
      if (sequence) compatibility('Historical sequence number metadata.', location);
      if (!/^G0*4/i.test(originalValue) && originalValue !== originalValue.toUpperCase())
        compatibility('Historical lowercase command spelling.', location);
      // Canonical G04 permits adjacent comment text. A digit after a shortened G4
      // belongs to the control number, for example G40.
      if (/^(?:G04|G0*4(?=\D|$))/.test(value)) {
        checkRegionWord(originalValue, location);
        if (!/^G04/.test(originalValue.replace(/^N\d+/i, '')))
          compatibility('Historical comment-code spelling.', location);
        const comment = originalValue.replace(/^N\d+/i, '').replace(/^G0*4\s?/i, '');
        const attribute = /^#@!\s+(T[FAOD].*)$/.exec(comment.replace(/,[\r\n]+/g, ','))?.[1];
        if (!legacy && (comment.includes('%') || (comment.startsWith('#@!') && !attribute)))
          report('INVALID_COMMENT', 'Invalid reserved comment or delimiter.', location);
        if (attribute) parseParameter(attribute, raw, location, location);
        else
          commands.push({
            kind: 'comment',
            text: decodeString(comment.replace(/,[\r\n]+/g, ','), location),
            raw,
            span: location,
          });
      } else if (sequence && value === '')
        commands.push({ kind: 'comment', text: sequence[0], raw, span: location });
      else if (/^M0*(?:0|2)$/.test(value)) {
        checkRegionWord(originalValue, location);
        const code = Number(value.slice(1)) === 0 ? 'M00' : 'M02';
        if (value !== 'M02') compatibility('Historical end-of-file spelling/control.', location);
        commands.push({ kind: 'end', code, raw, span: location });
        ended = true;
      } else if (/^M0*1$/.test(value)) {
        checkRegionWord(originalValue, location);
        compatibility('Deprecated optional stop, no image effect.', location);
        commands.push({ kind: 'control', code: 'M01', raw, span: location });
      } else {
        // Tokenise only supported named fields and require their concatenation to cover the entire word, so
        // malformed suffixes are not silently skipped.
        const fields = Array.from(value.matchAll(/([XYIJDG])([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g));
        if (!fields.length || fields.map((field) => field[0]).join('') !== value) {
          const g = /^G(\d+)/.exec(value);
          if (/^[XYIJD]|^M0*[012]/.test(value) || (g && knownG.has(Number(g[1]))))
            report('INVALID_OPERATION', 'Malformed Gerber word.', location);
          unknown(raw, location);
          continue;
        }
        if (/^G\d+$/.test(value) && !knownG.has(Number(value.slice(1)))) {
          unknown(raw, location, 'UNSUPPORTED_G_CODE');
          continue;
        }
        checkRegionWord(originalValue, location);
        const coordinates: { x?: string; y?: string; i?: string; j?: string } = {};
        const gCodes: string[] = [];
        let dCode: string | undefined;
        const seen = new Set<string>();
        let rank = -1;
        for (const field of fields) {
          const key = field[1] ?? '';
          const number = field[2] ?? '';
          const nextRank = key === 'G' ? 0 : 'XYIJD'.indexOf(key) + 1;
          if (nextRank < rank) {
            // Named coordinates can be permuted without changing their meaning;
            // keep controls first and the operation last to avoid ambiguous recovery.
            const compatibleOrder = legacy && 'XYIJ'.includes(key) && !seen.has('D');
            report(
              'FIELD_ORDER',
              compatibleOrder
                ? 'Non-canonical coordinate field order accepted by name; expected X, Y, I, J.'
                : 'Expected G, X, Y, I, J, D field order.',
              location,
              compatibleOrder ? 'warning' : 'error',
            );
          }
          rank = nextRank;
          if (seen.has(key) && key !== 'G')
            report('DUPLICATE_FIELD', `Duplicate ${key} field.`, location);
          seen.add(key);
          if (key === 'G') {
            if (!/^\d+$/.test(number) || !knownG.has(Number(number)))
              report('UNSUPPORTED_G_CODE', `Unsupported G${number}.`, location);
            if ([54, 55, 70, 71, 90, 91, 74].includes(Number(number)) || number.length !== 2)
              compatibility(`Historical G${number} instruction/spelling.`, location);
            gCodes.push(number);
            if (Number(number) === 36) {
              if (region) report('INVALID_REGION', 'Nested G36.', location);
              region = true;
              regionHasMove = false;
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
          } else {
            if (number.includes('.')) compatibility('Explicit decimal coordinate.', location);
            coordinates[key.toLowerCase() as keyof CoordinateLexemes] = number;
          }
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
        if (!legacy && (gCodes.length > 1 || (gCodes.length && dCode !== undefined)))
          compatibility('Plot state and operations require separate commands.', location);
        if (!legacy && dCode !== undefined && Number(dCode) < 10 && !/^0[123]$/.test(dCode))
          report('INVALID_OPERATION', 'Use D01, D02 or D03.', location);
        if (!legacy && (coordinates.i === undefined) !== (coordinates.j === undefined))
          report('INVALID_OPERATION', 'Supply both circular offsets.', location);
        if (dCode === undefined && Object.keys(coordinates).length)
          compatibility('Deprecated coordinate word without explicit operation code.', location);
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
  // EOF and closure checks require the unread suffix when parsing has stopped early.
  if (!stoppedAtLimit) {
    if (!ended) report('MISSING_EOF', 'Missing mandatory M02.', span(text.length, text.length));
    if (repeat && ended && legacy)
      compatibility('End-of-file implicitly closes historical SR.', span(text.length, text.length));
    if (region || block || (repeat && !legacy))
      report(
        'UNCLOSED_BLOCK',
        'Region, aperture block or repeat was not closed.',
        span(text.length, text.length),
      );
  }
  return {
    commands,
    diagnostics,
    sourceInfo: { encoding: 'ascii-compatible', length: text.length },
  };
};
