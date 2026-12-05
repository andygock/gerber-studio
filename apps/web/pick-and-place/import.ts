import type { ImportFile } from '../import/board';
import {
  type Centroid,
  type CentroidSourceRow,
  centroidLimits,
  normaliseHeading,
  validCentroidCoordinate,
} from './model';
import {
  type CentroidUnit,
  centroidUnitPattern,
  millimetresPerCentroidUnit,
  parseCentroidUnit,
} from './units';

export const centroidFileExtensions = '.csv,.tsv,.xlsx,.pos,.mnt,.mnb,.pnp,.centroid,.xy,.txt';
const explicitExtensions = /\.(csv|tsv|xlsx|pos|mnt|mnb|pnp|centroid|xy)$/i;
const textExtension = /\.txt$/i;
export const centroidCandidate = (name: string, includeAmbiguousText = true) =>
  explicitExtensions.test(name) || (includeAmbiguousText && textExtension.test(name));

type Layout = {
  row: number;
  reference: number;
  x: number;
  y: number;
  angle: number;
  labels: string[];
};
const numberPattern = '[+-]?(?:\\d+(?:[.,]\\d*)?|[.,]\\d+)(?:e[+-]?\\d+)?';
const coordinatePattern = new RegExp(`^(${numberPattern})(?:\\s*(${centroidUnitPattern}))?$`, 'i');
const unitDeclaration = new RegExp(
  `^\\s*(?:#|//)?\\s*units?\\s*(?:[:=]\\s*|\\s+)(${centroidUnitPattern})\\s*$`,
  'i',
);
const anglePattern = new RegExp(`^(${numberPattern})(?:\\s*(?:°|deg|degrees?))?$`, 'i');
const metric = (text: string | undefined, pattern: RegExp) => {
  const value = text?.trim().match(pattern)?.[1];
  return value === undefined ? NaN : Number(value.replace(',', '.'));
};
const normalise = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');
// Keep the help dialog's readable header names in the same priority order the importer uses.
export const centroidHeaderAliases = {
  reference: [
    'Designator',
    'RefDes',
    'Ref',
    'Reference Designator',
    'Reference',
    'Component Designator',
    'Ref Name',
    // Prefer explicit reference designators when an export also contains a placement ID.
    'Placement ID',
    'Placement Identifier',
    'Placement Designator',
    'Placement Reference',
  ],
  x: [
    'Mid X',
    'Centroid X',
    'Center X',
    'Centre X',
    'PosX',
    'Position X',
    'X Position',
    'X Location',
    'X Coord',
    'X Coordinate',
    'X',
    'Ref X',
  ],
  y: [
    'Mid Y',
    'Centroid Y',
    'Center Y',
    'Centre Y',
    'PosY',
    'Position Y',
    'Y Position',
    'Y Location',
    'Y Coord',
    'Y Coordinate',
    'Y',
    'Ref Y',
  ],
  angle: ['Rotation', 'Rot', 'Angle', 'Orientation', 'Theta'],
} as const;
const aliases = {
  reference: centroidHeaderAliases.reference.map(normalise),
  x: centroidHeaderAliases.x.map(normalise),
  y: centroidHeaderAliases.y.map(normalise),
  angle: centroidHeaderAliases.angle.map(normalise),
};
const coordinateUnit = new RegExp(`(?:[\\s_([]|(?<=[xy]))(${centroidUnitPattern})[)\\]\\s]*$`, 'i');
const angleUnit = /(?:degrees?|deg|°)\s*[)\]]?$/i;

function headerLayout(labels: string[], row: number): Layout {
  const names = labels.map((label) =>
    normalise(label.replace(coordinateUnit, '').replace(angleUnit, '')),
  );
  const find = (choices: string[]) =>
    choices.map((alias) => names.indexOf(alias)).find((column) => column >= 0) ?? -1;
  const reference = find(aliases.reference);
  const x = find(aliases.x);
  const y = find(aliases.y);
  return { row, reference, x, y, angle: find(aliases.angle), labels };
}

const delimiterNames: Record<string, string> = {
  ',': 'Comma',
  '\t': 'Tab',
  ';': 'Semicolon',
  ' ': 'Whitespace',
};
const fieldSample = (value: string) =>
  JSON.stringify(value.length > 80 ? `${value.slice(0, 80)}…` : value);

// Quoting is shared by comma, tab, semicolon and whitespace exports, including multiline fields.
function splitRows(source: string, delimiter: string, rows: CentroidSourceRow[]) {
  let line = 1,
    rowStart = 1,
    quoteStart = 1;
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false;
  const endField = () => {
    if (row.length >= centroidLimits.columns)
      throw new Error(`Line ${rowStart}: exceeds the ${centroidLimits.columns}-column limit.`);
    row.push(field.trim());
    field = '';
    closed = false;
  };
  const endRow = () => {
    if (delimiter !== ' ' || field || closed) endField();
    if (row.some(Boolean)) {
      if (rows.length >= centroidLimits.rows + 100)
        throw new Error(
          `Line ${rowStart}: exceeds the ${centroidLimits.rows + 100} non-empty row limit.`,
        );
      rows.push({ cells: row, line: rowStart });
    }
    row = [];
  };
  for (let i = 0; i < source.length; i++) {
    const char = source.charAt(i);
    if (char === '"') {
      if (quoted && source[i + 1] === '"') {
        field += char;
        i++;
      } else if (quoted) {
        quoted = false;
        closed = true;
      } else if (!closed && !field.trim()) {
        field = '';
        quoted = true;
        quoteStart = line;
      } else throw new Error(`Line ${line}, field ${row.length + 1}: unexpected double quote.`);
    } else if (char === '\r' || char === '\n') {
      const crlf = char === '\r' && source[i + 1] === '\n';
      if (quoted) field += crlf ? '\r\n' : char;
      else {
        endRow();
        rowStart = line + 1;
      }
      if (crlf) i++;
      line++;
    } else if (quoted) {
      field += char;
    } else if (delimiter === ' ' ? /[ \t]/.test(char) : char === delimiter) {
      if (delimiter !== ' ' || field || closed) endField();
    } else if (!closed) field += char;
    else if (char.trim())
      throw new Error(
        `Line ${line}, field ${row.length + 1}: unexpected text after a closing quote.`,
      );
  }
  if (quoted)
    throw new Error(`Line ${quoteStart}, field ${row.length + 1}: unclosed quoted field.`);
  endRow();
}

const isComment = (row: string[]) => /^\s*(?:#|\/\/)/.test(row[0] ?? '');
const declaredUnit = (row: string[]) =>
  parseCentroidUnit(row.join(' ').match(unitDeclaration)?.[1]);
const isData = ({ cells }: CentroidSourceRow) => !isComment(cells) && !declaredUnit(cells);
const headerCandidates = (rows: CentroidSourceRow[]) =>
  rows.slice(0, 100).map(({ cells: row }, index) => {
    const cells = Array.from(row);
    if (isComment(row)) {
      cells[0] = (cells[0] ?? '').replace(/^\s*(?:#|\/\/)\s*/, '');
      if (!cells[0]) cells.shift();
    }
    return headerLayout(cells, index);
  });
const missingColumns = ({ reference, x, y }: Layout) =>
  [reference < 0 ? 'Designator' : '', x < 0 ? 'X' : '', y < 0 ? 'Y' : ''].filter(Boolean);
const firstHeader = (rows: CentroidSourceRow[]) =>
  headerCandidates(rows).find((header) => !missingColumns(header).length);

const bestHeaderCandidate = (rows: CentroidSourceRow[]) =>
  headerCandidates(rows).reduce<Layout | undefined>((previous, current) => {
    if (!previous || missingColumns(current).length < missingColumns(previous).length)
      return current;
    return previous;
  }, undefined);

function describeUnrecognisedColumns(
  rows: CentroidSourceRow[],
  location: string,
  best: Layout | undefined,
) {
  if (!best) return 'No non-empty rows.';
  const labels = best.labels.slice(0, 10).map(fieldSample).join(', ');
  const line = rows[best.row]?.line;
  return `${location} ${line} fields: ${labels}${best.labels.length > 10 ? ` (+${best.labels.length - 10} more)` : ''}. Missing recognised columns: ${missingColumns(best).join(', ')}.`;
}

function headerlessLayout(rows: CentroidSourceRow[]): Layout | null {
  const row = rows.find(isData)?.cells;
  if (!row || !/^[\p{L}][\p{L}\d_.:+/-]*\d[\p{L}\d_.:+/-]*$/u.test(row[0] ?? '')) return null;
  const numericPair = (x: number) =>
    [x, x + 1].every((column) => Number.isFinite(metric(row[column], coordinatePattern)));
  if (row.length >= 7 && /^(?:top|bottom|front|back|t|b)$/i.test(row[6] ?? '') && numericPair(3))
    return {
      row: -1,
      reference: 0,
      x: 3,
      y: 4,
      angle: 5,
      labels: ['Designator', 'Value', 'Package', 'X', 'Y', 'Rotation', 'Side'],
    };
  if (!numericPair(1)) return null;
  const sideFirst = /^(?:top|bottom|front|back|t|b)$/i.test(row[3] ?? '');
  return {
    row: -1,
    reference: 0,
    x: 1,
    y: 2,
    angle: sideFirst ? 4 : 3,
    labels: sideFirst
      ? ['Designator', 'X', 'Y', 'Side', 'Rotation']
      : ['Designator', 'X', 'Y', 'Rotation', 'Side'],
  };
}

function readPoints(rows: CentroidSourceRow[], layout: Layout, location: string) {
  const { reference, x: xColumn, y: yColumn, angle: angleColumn, labels } = layout;
  const column = (index: number) => `${index + 1} (${fieldSample(labels[index] ?? '')})`;
  const layoutDescription = [
    layout.row < 0
      ? 'Headerless layout.'
      : `Header at ${location.toLowerCase()} ${rows[layout.row]?.line}.`,
    `Designator column ${column(reference)}, X column ${column(xColumn)}, Y column ${column(yColumn)}${angleColumn < 0 ? '' : `, rotation column ${column(angleColumn)}`}.`,
  ].join('\n');
  let rejected = 0;
  const examples: string[] = [];
  const points: Centroid[] = [];
  const data = rows.slice(layout.row + 1).filter(isData);
  if (data.length > centroidLimits.rows)
    throw new Error(
      `Found ${data.length} data rows. The limit is ${centroidLimits.rows} per file.\n${layoutDescription}`,
    );
  // One unit governs both axes and any unsuffixed cells. Contradictory evidence is unsafe to infer.
  let unit: CentroidUnit | null = null;
  const declare = (next: CentroidUnit | null, where: string) => {
    if (!next) return;
    if (unit && next !== unit)
      throw new Error(`${where} declares ${next}, conflicting with ${unit}.\n${layoutDescription}`);
    unit = next;
  };
  const preamble = rows.slice(0, layout.row < 0 ? rows.findIndex(isData) : layout.row);
  for (const { cells, line } of preamble) declare(declaredUnit(cells), `${location} ${line}`);
  for (const index of [xColumn, yColumn])
    declare(
      parseCentroidUnit(labels[index]?.match(coordinateUnit)?.[1]),
      `Column ${column(index)}`,
    );
  for (const { cells, line } of data) {
    for (const index of [xColumn, yColumn])
      declare(
        parseCentroidUnit(cells[index]?.trim().match(coordinatePattern)?.[2]),
        `${location} ${line}, column ${column(index)}`,
      );
  }
  const factor = millimetresPerCentroidUnit[unit ?? 'mm'];
  for (const { cells: row, line } of data) {
    const designator = row[layout.reference]?.trim();
    const x = metric(row[xColumn], coordinatePattern) * factor;
    const y = metric(row[yColumn], coordinatePattern) * factor;
    const heading = row[layout.angle]?.trim();
    const angle = heading ? metric(heading, anglePattern) : null;
    if (
      !designator ||
      designator.length > centroidLimits.fieldLength ||
      !validCentroidCoordinate(x) ||
      !validCentroidCoordinate(y) ||
      (angle !== null && !Number.isFinite(angle))
    ) {
      rejected++;
      // Cap samples and cell excerpts so invalid files cannot create an oversized report.
      if (examples.length < 8) {
        const value = (index: number) => (row[index] ? fieldSample(row[index]) : '(empty)');
        const reasons = [
          !designator
            ? 'Designator is empty'
            : designator.length > centroidLimits.fieldLength
              ? `Designator has ${designator.length} characters (limit ${centroidLimits.fieldLength})`
              : '',
          !validCentroidCoordinate(x)
            ? `X ${value(xColumn)} is invalid (expected a coordinate within ±${centroidLimits.coordinateMm} mm after conversion)`
            : '',
          !validCentroidCoordinate(y)
            ? `Y ${value(yColumn)} is invalid (expected a coordinate within ±${centroidLimits.coordinateMm} mm after conversion)`
            : '',
          angle !== null && !Number.isFinite(angle)
            ? `rotation ${value(angleColumn)} is invalid (expected degrees)`
            : '',
        ].filter(Boolean);
        examples.push(`${location} ${line}: ${reasons.join('; ')}.`);
      }
      continue;
    }
    const fields = row
      .flatMap((value, index) =>
        value.trim() && ![layout.reference, layout.x, layout.y, layout.angle].includes(index)
          ? [
              {
                label: (layout.labels[index] || `Column ${index + 1}`).slice(
                  0,
                  centroidLimits.fieldLength,
                ),
                value: value.slice(0, centroidLimits.fieldLength),
              },
            ]
          : [],
      )
      .slice(0, centroidLimits.fields);
    points.push({
      designator,
      position: { x, y },
      angle: angle === null ? null : normaliseHeading(angle),
      fields,
    });
  }
  if (!points.length)
    throw new Error(
      [
        'No usable centroid rows with a designator and metric X/Y.',
        layoutDescription,
        `${rejected} data rows rejected${rejected > examples.length ? ` (first ${examples.length} shown)` : ''}.`,
        ...examples,
      ].join('\n'),
    );
  // Repeated shared strings can expand dramatically when stored with each project centroid.
  const bytes = new TextEncoder().encode(JSON.stringify(points)).length;
  if (bytes > 2 * 1024 * 1024)
    throw new Error(
      `Centroid details would use ${bytes} bytes for ${points.length} placements, exceeding the 2 MiB per-file project limit.\n${layoutDescription}`,
    );
  return { points, rejected, unit };
}

export function parseCentroidText(source: string, name: string, required = false) {
  source = source.replace(/^\uFEFF/, '');
  const ambiguous = !explicitExtensions.test(name);
  // Score headers before headerless layouts so a numeric-looking preamble cannot steal a known format.
  const delimiters = /\.tsv$/i.test(name) ? ['\t', ',', ';', ' '] : [',', '\t', ';', ' '];
  const tables = new Map<string, CentroidSourceRow[]>();
  const attempts = new Map<string, string>();
  let malformedHeader = false;
  for (const delimiter of delimiters) {
    const rows: CentroidSourceRow[] = [];
    try {
      splitRows(source, delimiter, rows);
    } catch (error) {
      // A complete header can identify a TXT placement file even if a later row is malformed.
      const header = firstHeader(rows);
      const hasHeader = header && !columnsLookLikeArtwork(rows);
      malformedHeader ||= Boolean(hasHeader);
      const message = error instanceof Error ? error.message : String(error);
      attempts.set(
        delimiter,
        hasHeader ? `Header recognised at line ${rows[header.row]?.line}. ${message}` : message,
      );
      continue;
    }
    const header = firstHeader(rows);
    if (header) {
      if (!required && ambiguous && columnsLookLikeArtwork(rows)) return null;
      // Once a real header was detected, its unit or data error belongs to this file.
      try {
        return readPoints(rows, header, 'Line');
      } catch (error) {
        throw new Error(
          `${delimiterNames[delimiter]}-separated text\n${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    tables.set(delimiter, rows);
  }
  if (!required && ambiguous && !textExtension.test(name)) return null;
  let best: ReturnType<typeof readPoints> | null = null;
  let recognisedLayout = false;
  let partialHeader = false;
  for (const [delimiter, rows] of tables) {
    const layout = headerlessLayout(rows);
    if (!layout) {
      const candidate = bestHeaderCandidate(rows);
      // Two recognised required columns are evidence of a placement table in a shared TXT drop.
      partialHeader ||=
        !!candidate && missingColumns(candidate).length === 1 && !columnsLookLikeArtwork(rows);
      attempts.set(delimiter, describeUnrecognisedColumns(rows, 'Line', candidate));
      continue;
    }
    recognisedLayout = true;
    try {
      const parsed = readPoints(rows, layout, 'Line');
      if (
        !best ||
        parsed.points.length > best.points.length ||
        (parsed.points.length === best.points.length && parsed.rejected < best.rejected)
      )
        best = parsed;
    } catch (error) {
      attempts.set(delimiter, error instanceof Error ? error.message : String(error));
    }
  }
  if (best || (!required && ambiguous && !recognisedLayout && !malformedHeader && !partialHeader))
    return best;
  throw new Error(
    [
      malformedHeader
        ? 'A placement header was recognised, but the table could not be read.'
        : recognisedLayout
          ? 'No headerless layout yielded usable placements.'
          : unrecognisedColumns,
      ...delimiters.map((delimiter) => `${delimiterNames[delimiter]}: ${attempts.get(delimiter)}`),
    ].join('\n'),
  );
}

const unrecognisedColumns =
  'Centroid columns were not recognised in the first 100 non-empty rows. Use Designator, X and Y, with optional Rotation.';

function columnsLookLikeArtwork(rows: CentroidSourceRow[]) {
  return rows
    .slice(0, 10)
    .some(({ cells }) => /^\s*(?:%FS|%MO|%ADD|G04.*\*)/i.test(cells[0] ?? ''));
}

export type CentroidInput = {
  name: string;
  required: boolean;
  bytes: ArrayBuffer | null;
  text: string;
};

// The shared picker may send a .txt Gerber. Only claim ambiguous text after recognising a layout.
export async function readCentroidFile(
  file: ImportFile,
  required = false,
  parse: (input: CentroidInput) => ReturnType<typeof parseCentroidInput> = parseCentroidInput,
) {
  if (!centroidCandidate(file.name)) {
    if (!required) return null;
    throw new Error(
      `Unsupported placement file extension. Supported extensions: ${centroidFileExtensions.replaceAll(',', ', ')}.`,
    );
  }
  if (file.failure) {
    if (!required && textExtension.test(file.name)) return null;
    throw new Error(`File preparation failed. ${file.failure}`);
  }
  if (file.size > centroidLimits.fileBytes) {
    if (!required && textExtension.test(file.name)) return null;
    throw new Error('Centroid files are limited to 8 MiB.');
  }
  const bytes = file.arrayBuffer ? await file.arrayBuffer() : null;
  if (bytes && bytes.byteLength !== file.size)
    throw new Error(
      `File size mismatch. Expected ${file.size} bytes and read ${bytes.byteLength} bytes.`,
    );
  return parse({ name: file.name, required, bytes, text: bytes ? '' : await file.text() });
}

export async function parseCentroidInput({ name, required, bytes, text }: CentroidInput) {
  if (/\.xlsx$/i.test(name)) {
    if (!bytes) throw new Error('Workbook cannot be read.');
    let worksheet = 'XLSX workbook';
    try {
      const { firstWorksheet } = await import('./xlsx');
      const { name, rows } = firstWorksheet(new Uint8Array(bytes));
      worksheet = name ? `First worksheet ${fieldSample(name)}` : 'First worksheet';
      const layout = firstHeader(rows) ?? headerlessLayout(rows);
      if (!layout)
        throw new Error(
          `${unrecognisedColumns}\n${describeUnrecognisedColumns(rows, 'Worksheet row', bestHeaderCandidate(rows))}`,
        );
      return readPoints(rows, layout, 'Worksheet row');
    } catch (error) {
      throw new Error(`${worksheet}\n${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const encoding = bytes ? new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength)) : [];
  const decoder = new TextDecoder(
    encoding[0] === 0xff && encoding[1] === 0xfe
      ? 'utf-16le'
      : encoding[0] === 0xfe && encoding[1] === 0xff
        ? 'utf-16be'
        : 'utf-8',
  );
  const source = bytes ? decoder.decode(bytes) : text;
  try {
    return parseCentroidText(source, name, required);
  } catch (error) {
    throw new Error(
      `Text encoding: ${bytes ? decoder.encoding.toUpperCase() : 'browser-decoded text'}\n${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
