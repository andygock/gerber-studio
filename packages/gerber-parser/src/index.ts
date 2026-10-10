export type GerberSource = string | Uint8Array;

/** Offsets are zero-based UTF-16 indices; lines and columns are one-based. End is exclusive. */
export interface SourceSpan {
  readonly startOffset: number;
  readonly endOffset: number;
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}

export interface GerberDiagnostic {
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  readonly span?: SourceSpan;
}

export interface CoordinateLexemes {
  readonly x?: string;
  readonly y?: string;
  readonly i?: string;
  readonly j?: string;
}

interface CommandBase {
  readonly raw: string;
  readonly span: SourceSpan;
}

export type GerberParameter =
  | {
      readonly code: 'FS';
      readonly zeroSuppression: 'leading' | 'trailing';
      readonly notation: 'absolute' | 'incremental';
      readonly x: readonly [number, number];
      readonly y: readonly [number, number];
    }
  | { readonly code: 'MO'; readonly units: 'mm' | 'in' }
  | {
      readonly code: 'AD';
      readonly aperture: string;
      readonly template: string;
      readonly modifiers: readonly string[];
    }
  | { readonly code: 'LP'; readonly polarity: 'dark' | 'clear' }
  | { readonly code: 'AM'; readonly name: string; readonly statements: readonly MacroStatement[] }
  | {
      readonly code: 'AB' | 'SR' | 'LM' | 'LR' | 'LS' | 'TF' | 'TA' | 'TO' | 'TD';
      readonly body: string;
    };

/** Macro expressions stay lossless; evaluation belongs to the interpreter. */
export type MacroStatement =
  | {
      readonly kind: 'comment';
      readonly text: string;
      readonly raw: string;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'assignment';
      readonly variable: string;
      readonly expression: string;
      readonly raw: string;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'primitive';
      readonly code: string;
      readonly expressions: readonly string[];
      readonly raw: string;
      readonly span: SourceSpan;
    };

export type GerberCommand = CommandBase &
  (
    | {
        readonly kind: 'operation';
        readonly coordinates: CoordinateLexemes;
        readonly dCode?: string;
        readonly gCodes: readonly string[];
      }
    | {
        readonly kind: 'parameter';
        readonly parameter: GerberParameter;
        readonly blockSpan: SourceSpan;
      }
    | { readonly kind: 'comment'; readonly text: string }
    | { readonly kind: 'end'; readonly code: 'M02' }
    | { readonly kind: 'unknown'; readonly geometryImpact: 'unknown' }
  );

export interface GerberParseOptions {
  readonly strict?: boolean;
}
export interface GerberParseResult {
  readonly commands: readonly GerberCommand[];
  readonly diagnostics: readonly GerberDiagnostic[];
  readonly sourceInfo: { readonly encoding: 'ascii-compatible'; readonly length: number };
}

/** Stateless syntax API; coordinate interpretation belongs to the interpreter. */
export type GerberParser = (
  source: GerberSource,
  options?: GerberParseOptions,
) => GerberParseResult;
export const parserImplementationStatus = 'IMPLEMENTED' as const;

export const parseGerber: GerberParser = (source, options = {}) => {
  const text =
    typeof source === 'string'
      ? source
      : Array.from(source, (byte) => String.fromCharCode(byte)).join('');
  const commands: GerberCommand[] = [];
  const diagnostics: GerberDiagnostic[] = [];
  const lineStarts = [0];
  for (let n = 0; n < text.length; n++) if (text[n] === '\n') lineStarts.push(n + 1);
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
  const error = (code: string, message: string, location: SourceSpan) =>
    diagnostics.push({ severity: 'error', code, message, span: location });
  const unknown = (raw: string, location: SourceSpan) => {
    commands.push({ kind: 'unknown', geometryImpact: 'unknown', raw, span: location });
    diagnostics.push({
      severity: options.strict === false ? 'warning' : 'error',
      code: 'UNKNOWN_COMMAND',
      message: `Unrecognised command: ${raw}`,
      span: location,
    });
  };
  let offset = 0;
  let ended = false;
  if (
    Array.from(text).some((character) => {
      const code = character.charCodeAt(0);
      return ![9, 10, 13].includes(code) && (code < 32 || code > 126);
    })
  )
    error('INVALID_ENCODING', 'Gerber input must be ASCII-compatible.', span(0, text.length));
  while (offset < text.length) {
    if (/\s/.test(text[offset] ?? '')) {
      offset++;
      continue;
    }
    const start = offset;
    const extended = text[offset] === '%';
    const end = text.indexOf(extended ? '%' : '*', offset + (extended ? 1 : 0));
    if (end < 0) {
      error('UNTERMINATED_COMMAND', 'Command terminator missing.', span(start, text.length));
      unknown(text.slice(start), span(start, text.length));
      break;
    }
    offset = end + 1;
    const raw = text.slice(start, offset);
    const location = span(start, offset);
    if (ended) error('AFTER_EOF', 'Command after M02.', location);
    if (extended) {
      const body = text.slice(start + 1, end);
      if (!body.endsWith('*')) {
        error('INVALID_PARAMETER', 'Extended parameter must end with *%.', location);
        unknown(raw, location);
        continue;
      }
      const value = body.slice(0, -1);
      let parameter: GerberParameter | undefined;
      const match = value.match(/^FS([LT])([AI])X([1-6])([1-6])Y([1-6])([1-6])$/);
      const apertureMatch = value.match(/^ADD(\d+)([A-Za-z_][A-Za-z0-9_.$]*)(?:,([+\-\d.X]+))?$/);
      if (match)
        parameter = {
          code: 'FS',
          zeroSuppression: match[1] === 'L' ? 'leading' : 'trailing',
          notation: match[2] === 'A' ? 'absolute' : 'incremental',
          x: [Number(match[3]), Number(match[4])],
          y: [Number(match[5]), Number(match[6])],
        };
      else if (value === 'MOMM' || value === 'MOIN')
        parameter = { code: 'MO', units: value === 'MOMM' ? 'mm' : 'in' };
      else if (apertureMatch)
        parameter = {
          code: 'AD',
          aperture: apertureMatch[1] ?? '',
          template: apertureMatch[2] ?? '',
          modifiers: apertureMatch[3]?.split('X') ?? [],
        };
      else if (value === 'LPD' || value === 'LPC')
        parameter = { code: 'LP', polarity: value === 'LPD' ? 'dark' : 'clear' };
      if (parameter)
        commands.push({ kind: 'parameter', raw, span: location, blockSpan: location, parameter });
      else unknown(raw, location);
    } else {
      const value = raw.slice(0, -1);
      if (/^G0?4(?:\s|$)/.test(value))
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
        for (const field of fields) {
          const key = field[1] ?? '';
          const number = field[2] ?? '';
          if (seen.has(key) && key !== 'G')
            error('DUPLICATE_FIELD', `Duplicate ${key} field.`, location);
          seen.add(key);
          if (key === 'G') gCodes.push(number);
          else if (key === 'D') dCode = number;
          else coordinates[key.toLowerCase() as keyof CoordinateLexemes] = number;
        }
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
  if (!ended) error('MISSING_EOF', 'Missing mandatory M02.', span(text.length, text.length));
  return {
    commands,
    diagnostics,
    sourceInfo: { encoding: 'ascii-compatible', length: text.length },
  };
};
