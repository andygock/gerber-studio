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

const elements = (root: Document | Element, name: string) =>
  Array.from(root.getElementsByTagNameNS('*', name));
const cellText = (element: Element) =>
  elements(element, 't')
    .filter((node) => node.parentElement?.localName !== 'rPh')
    .map((node) => node.textContent)
    .join('');

export function firstWorksheet(bytes: Uint8Array): { name: string; rows: CentroidSourceRow[] } {
  const entries = new Map(
    extractZip(bytes, undefined, spreadsheetLimits).map((entry) => [entry.name, entry]),
  );
  const xml = (path: string) => {
    const entry = entries.get(path);
    if (!entry) throw new Error(`Workbook is missing the required part ${path}.`);
    const content = new TextDecoder('utf-8', { fatal: true }).decode(entry.bytes);
    if (/<!DOCTYPE|<!ENTITY/i.test(content))
      throw new Error(`Unsafe workbook XML declaration in ${path}.`);
    const doc = new DOMParser().parseFromString(content, 'application/xml');
    if (elements(doc, 'parsererror').length) throw new Error(`Invalid workbook XML in ${path}.`);
    return doc;
  };
  const packageRelation = elements(xml('_rels/.rels'), 'Relationship').find((relation) =>
    relation.getAttribute('Type')?.endsWith('/officeDocument'),
  );
  if (!packageRelation || packageRelation.getAttribute('TargetMode') === 'External')
    throw new Error('Workbook part is unavailable.');
  const workbook = resolvePart('', packageRelation.getAttribute('Target') ?? '');
  const first = elements(xml(workbook), 'sheet')[0];
  // The workbook owns tab order. The first tab need not be worksheets/sheet1.xml.
  const sheetId =
    first && Array.from(first.attributes).find((attribute) => attribute.localName === 'id')?.value;
  const slash = workbook.lastIndexOf('/') + 1;
  const relations = elements(
    xml(`${workbook.slice(0, slash)}_rels/${workbook.slice(slash)}.rels`),
    'Relationship',
  );
  const sheet = relations.find(
    (relation) =>
      relation.getAttribute('Id') === sheetId &&
      relation.getAttribute('Type')?.endsWith('/worksheet'),
  );
  if (!sheet || sheet.getAttribute('TargetMode') === 'External')
    throw new Error('The first workbook tab must be a worksheet.');
  const strings = relations.find((relation) =>
    relation.getAttribute('Type')?.endsWith('/sharedStrings'),
  );
  if (strings?.getAttribute('TargetMode') === 'External')
    throw new Error('External workbook strings are unsupported.');
  const shared = strings
    ? elements(xml(resolvePart(workbook, strings.getAttribute('Target') ?? '')), 'si').map(cellText)
    : [];
  const sheetData = elements(
    xml(resolvePart(workbook, sheet.getAttribute('Target') ?? '')),
    'sheetData',
  )[0];
  if (!sheetData) throw new Error('The first worksheet is empty.');
  const name = first?.getAttribute('name') ?? '';
  const rows: CentroidSourceRow[] = [];
  let line = 0;
  for (const row of elements(sheetData, 'row')) {
    // Sparse worksheets may omit rows. Prefer the sheet's row number over the XML entry index.
    const rowNumber = Number(row.getAttribute('r'));
    line = Number.isSafeInteger(rowNumber) && rowNumber > 0 ? rowNumber : line + 1;
    const values: string[] = [];
    for (const cell of elements(row, 'c')) {
      const ref = cell.getAttribute('r');
      const letters = ref?.match(/^([A-Z]{1,3})[1-9]\d*$/)?.[1];
      if (ref && !letters) throw new Error(`Invalid cell reference in worksheet row ${line}.`);
      const column = letters
        ? [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1
        : values.length;
      const type = cell.getAttribute('t');
      // Only cached cell values are read. Workbook formulas and links never execute.
      const value = elements(cell, 'v')[0]?.textContent ?? '';
      const text =
        type === 'inlineStr'
          ? cellText(cell)
          : type === 's'
            ? /^\d+$/.test(value)
              ? shared[Number(value)]
              : undefined
            : type === 'e' || type === 'b'
              ? ''
              : value;
      if (text === undefined)
        throw new Error(`Invalid workbook shared string index in worksheet cell ${ref || line}.`);
      if (!text.trim()) continue;
      if (column >= centroidLimits.columns)
        throw new Error(
          `Worksheet row ${line} exceeds the ${centroidLimits.columns}-column limit.`,
        );
      values[column] = text;
    }
    if (!values.length) continue;
    if (rows.length >= centroidLimits.rows + 100)
      throw new Error(
        `Worksheet row ${line} exceeds the ${centroidLimits.rows + 100} non-empty row limit.`,
      );
    rows.push({ cells: Array.from(values, (value) => value ?? ''), line });
  }
  return { name, rows };
}
