import { SaxesParser, type SaxesTagNS } from 'saxes';
import { extractZip } from '../import/zip';
import { type CentroidSourceRow, centroidLimits } from './model';

const spreadsheetLimits = {
  compressed: centroidLimits.fileBytes,
  total: 24 * 1024 * 1024,
  entry: 12 * 1024 * 1024,
  entries: 256,
  ratio: 1_000,
};

// OOXML relationships use package paths. Resolve them entirely against the admitted ZIP entries.
function resolvePart(source: string, target: string): string {
  if (!target || /[:?#\\]/.test(target)) throw new Error('Invalid workbook part path.');
  const path = target.startsWith('/') ? [] : source.split('/').slice(0, -1);
  for (const part of target.replace(/^\//, '').split('/')) {
    if (part === '..') {
      if (!path.length) throw new Error('Workbook part path leaves the archive.');
      path.pop();
    } else if (part !== '.' && part) path.push(part);
  }
  return path.join('/');
}

const attribute = (tag: SaxesTagNS, name: string) => tag.attributes[name]?.value;
type XmlHandlers = {
  open?: (tag: SaxesTagNS, parent?: SaxesTagNS) => void;
  close?: (tag: SaxesTagNS, parent?: SaxesTagNS) => void;
  text?: (text: string, tag?: SaxesTagNS, parent?: SaxesTagNS) => void;
};

export function firstWorksheet(bytes: Uint8Array): { name: string; rows: CentroidSourceRow[] } {
  const entries = new Map<string, Uint8Array>();
  for (const entry of extractZip(bytes, undefined, spreadsheetLimits)) {
    if (entries.has(entry.name)) throw new Error(`Duplicate workbook part ${entry.name}.`);
    entries.set(entry.name, entry.bytes);
  }
  const xml = (path: string, handlers: XmlHandlers) => {
    const entry = entries.get(path);
    if (!entry) throw new Error(`Workbook is missing the required part ${path}.`);
    const stack: SaxesTagNS[] = [];
    const parser = new SaxesParser({ xmlns: true });
    let elements = 0;
    parser.on('doctype', () => {
      throw new Error(`Unsafe workbook XML declaration in ${path}.`);
    });
    parser.on('error', () => {
      throw new Error(`Invalid workbook XML in ${path}.`);
    });
    parser.on('opentag', (tag) => {
      if (++elements > 1_000_000 || stack.length >= 64)
        throw new Error(`Workbook XML exceeds structural limits in ${path}.`);
      handlers.open?.(tag, stack.at(-1));
      stack.push(tag);
    });
    parser.on('closetag', (tag) => {
      stack.pop();
      handlers.close?.(tag, stack.at(-1));
    });
    const text = (value: string) => handlers.text?.(value, stack.at(-1), stack.at(-2));
    parser.on('text', text);
    parser.on('cdata', text);
    const decoder = new TextDecoder('utf-8', { fatal: true });
    for (let i = 0; i < entry.length; i += 65536)
      parser.write(decoder.decode(entry.subarray(i, i + 65536), { stream: true }));
    parser.write(decoder.decode()).close();
  };

  const relationships = (path: string) => {
    const relations: SaxesTagNS[] = [];
    xml(path, {
      open: (tag, parent) => {
        if (tag.local !== 'Relationship' || parent?.local !== 'Relationships') return;
        if (relations.length >= 4096) throw new Error('Workbook has too many relationships.');
        relations.push(tag);
      },
    });
    return relations;
  };
  const packageRelation = relationships('_rels/.rels').find((relation) =>
    attribute(relation, 'Type')?.endsWith('/officeDocument'),
  );
  if (!packageRelation || attribute(packageRelation, 'TargetMode') === 'External')
    throw new Error('Workbook part is unavailable.');
  const workbook = resolvePart('', attribute(packageRelation, 'Target') ?? '');
  let name = '',
    sheetId: string | undefined,
    foundSheet = false;
  xml(workbook, {
    open: (tag, parent) => {
      // Tab order may differ from worksheet part numbering.
      if (foundSheet || tag.local !== 'sheet' || parent?.local !== 'sheets') return;
      foundSheet = true;
      name = (attribute(tag, 'name') ?? '').slice(0, centroidLimits.fieldLength);
      sheetId = Object.values(tag.attributes).find((attr) => attr.local === 'id')?.value;
    },
  });
  const slash = workbook.lastIndexOf('/') + 1;
  const relations = relationships(`${workbook.slice(0, slash)}_rels/${workbook.slice(slash)}.rels`);
  const sheet = relations.find(
    (relation) =>
      !!sheetId &&
      attribute(relation, 'Id') === sheetId &&
      attribute(relation, 'Type')?.endsWith('/worksheet'),
  );
  if (!sheet || attribute(sheet, 'TargetMode') === 'External')
    throw new Error('The first workbook tab must be a worksheet.');
  const strings = relations.find((relation) =>
    attribute(relation, 'Type')?.endsWith('/sharedStrings'),
  );
  const shared: string[] = [];
  if (strings) {
    if (attribute(strings, 'TargetMode') === 'External')
      throw new Error('External workbook strings are unsupported.');
    let current: string[] | null = null;
    xml(resolvePart(workbook, attribute(strings, 'Target') ?? ''), {
      open: (tag, parent) => {
        if (tag.local === 'si' && parent?.local === 'sst') current = [];
      },
      text: (text, tag, parent) => {
        if (tag?.local === 't' && parent?.local !== 'rPh') current?.push(text);
      },
      close: (tag, parent) => {
        if (current && tag.local === 'si' && parent?.local === 'sst') {
          shared.push(current.join(''));
          current = null;
        }
      },
    });
  }

  const rows: CentroidSourceRow[] = [];
  let line = 0,
    loadedCharacters = 0,
    values: string[] | null = null,
    nextColumn = 0;
  let sheetData: SaxesTagNS | undefined;
  let rowTag: SaxesTagNS | undefined;
  const columns = new Set<number>();
  let cell: {
    tag: SaxesTagNS;
    ref: string | undefined;
    column: number;
    type: string | undefined;
    text: string[];
    valueSeen: boolean;
  } | null = null;
  xml(resolvePart(workbook, attribute(sheet, 'Target') ?? ''), {
    open: (tag, parent) => {
      if (tag.local === 'sheetData' && parent?.local === 'worksheet') {
        if (sheetData) throw new Error('Worksheet has more than one sheetData element.');
        sheetData = tag;
      } else if (tag.local === 'row' && sheetData && parent === sheetData) {
        const rowNumber = Number(attribute(tag, 'r'));
        line = Number.isSafeInteger(rowNumber) && rowNumber > 0 ? rowNumber : line + 1;
        rowTag = tag;
        values = [];
        nextColumn = 0;
        columns.clear();
      } else if (values && tag.local === 'c' && parent === rowTag) {
        const ref = attribute(tag, 'r');
        const letters = ref?.match(/^([A-Z]{1,3})[1-9]\d*$/)?.[1];
        if (ref && !letters) throw new Error(`Invalid cell reference in worksheet row ${line}.`);
        const column = letters
          ? [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1
          : nextColumn;
        if (columns.has(column))
          throw new Error(
            `Duplicate worksheet cell ${ref || `column ${column + 1}`} in row ${line}.`,
          );
        columns.add(column);
        nextColumn = column + 1;
        cell = { tag, ref, column, type: attribute(tag, 't'), text: [], valueSeen: false };
      } else if (cell && tag.local === 'v' && parent === cell.tag) {
        if (cell.valueSeen)
          throw new Error(`Worksheet cell ${cell.ref || line} has more than one cached value.`);
        cell.valueSeen = true;
      }
    },
    text: (text, tag, parent) => {
      if (!cell) return;
      // Read cached values and inline strings. Formula elements and phonetic annotations are ignored.
      if (
        cell.type === 'inlineStr'
          ? tag?.local === 't' && parent?.local !== 'rPh'
          : tag?.local === 'v' && parent === cell.tag
      )
        cell.text.push(text);
    },
    close: (tag) => {
      if (cell && values && tag === cell.tag) {
        const { ref, column, type } = cell;
        const value = cell.text.join('');
        cell = null;
        const text =
          type === 's'
            ? /^\d+$/.test(value)
              ? shared[Number(value)]
              : undefined
            : type === 'e' || type === 'b'
              ? ''
              : value;
        if (text === undefined)
          throw new Error(`Invalid workbook shared string index in worksheet cell ${ref || line}.`);
        // Charge each use of shared text before scanning it or retaining it in a row.
        loadedCharacters += text.length;
        if (loadedCharacters > spreadsheetLimits.entry)
          throw new Error('Worksheet exceeds its decoded cell text limit.');
        if (!text.trim()) return;
        if (column >= centroidLimits.columns)
          throw new Error(
            `Worksheet row ${line} exceeds the ${centroidLimits.columns}-column limit.`,
          );
        values[column] = text;
      } else if (values && tag === rowTag) {
        if (values.length) {
          if (rows.length >= centroidLimits.rows + 100)
            throw new Error(
              `Worksheet row ${line} exceeds the ${centroidLimits.rows + 100} non-empty row limit.`,
            );
          rows.push({ cells: Array.from(values, (value) => value ?? ''), line });
        }
        values = null;
        rowTag = undefined;
      }
    },
  });
  if (!sheetData) throw new Error('The first workbook is missing worksheet data.');
  return { name, rows };
}
