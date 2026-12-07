import { dxfLimits } from './limits.js';

export const dxfArtworkAppId = 'GERBER_STUDIO_ARTWORK';

// Shared R2013 ownership, layers and handles for material and independent CAD linework.
export function dxfDocument(
  names: readonly string[],
  units: 'mm' | 'in',
  colours: readonly (string | undefined)[] = [],
  artwork = false,
) {
  const pairs: (string | number)[] = [];
  let count = 0;
  let vertices = 0;
  const put = (...values: (string | number)[]) => {
    if (count) {
      for (let i = 0; i < values.length; i += 2) {
        // The reader counts group 10 records after expanding the model-space entities.
        if (values[i] === 10 && ++vertices > dxfLimits.vertices)
          throw new Error(`DXF exceeds ${dxfLimits.vertices} vertices.`);
      }
    }
    pairs.push(...values);
  };
  let handle = 256;
  const id = () => (handle++).toString(16).toUpperCase();
  put(
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$ACADVER',
    1,
    'AC1027',
    9,
    '$INSUNITS',
    70,
    units === 'in' ? 1 : 4,
    9,
    '$HANDSEED',
    5,
    'FFFFFF',
    0,
    'ENDSEC',
  );
  put(
    0,
    'SECTION',
    2,
    'TABLES',
    0,
    'TABLE',
    2,
    'LTYPE',
    5,
    '1',
    330,
    '0',
    100,
    'AcDbSymbolTable',
    70,
    1,
  );
  put(
    0,
    'LTYPE',
    5,
    '2',
    330,
    '1',
    100,
    'AcDbSymbolTableRecord',
    100,
    'AcDbLinetypeTableRecord',
    2,
    'CONTINUOUS',
    70,
    0,
    3,
    'Solid line',
    72,
    65,
    73,
    0,
    40,
    0,
    0,
    'ENDTAB',
  );
  put(0, 'TABLE', 2, 'LAYER', 5, '3', 330, '0', 100, 'AcDbSymbolTable', 70, names.length + 1);
  for (const [index, name] of ['0', ...names].entries()) {
    put(
      0,
      'LAYER',
      5,
      id(),
      330,
      '3',
      100,
      'AcDbSymbolTableRecord',
      100,
      'AcDbLayerTableRecord',
      2,
      name,
      70,
      0,
      62,
      7,
      6,
      'CONTINUOUS',
    );
    const colour = colours[index - 1];
    if (colour !== undefined) {
      if (!/^#[0-9a-f]{6}$/i.test(colour)) throw new Error('Invalid DXF layer colour.');
      put(420, Number.parseInt(colour.slice(1), 16));
    }
  }
  put(0, 'ENDTAB', 0, 'TABLE', 2, 'BLOCK_RECORD', 5, '5', 330, '0', 100, 'AcDbSymbolTable', 70, 2);
  for (const [name, h] of [
    ['*Model_Space', '6'],
    ['*Paper_Space', '7'],
  ])
    put(
      0,
      'BLOCK_RECORD',
      5,
      h ?? '',
      330,
      '5',
      100,
      'AcDbSymbolTableRecord',
      100,
      'AcDbBlockTableRecord',
      2,
      name ?? '',
      70,
      0,
    );
  put(0, 'ENDTAB');
  if (artwork) {
    const table = id();
    put(0, 'TABLE', 2, 'APPID', 5, table, 330, '0', 100, 'AcDbSymbolTable', 70, 1);
    put(
      0,
      'APPID',
      5,
      id(),
      330,
      table,
      100,
      'AcDbSymbolTableRecord',
      100,
      'AcDbRegAppTableRecord',
      2,
      dxfArtworkAppId,
      70,
      0,
      0,
      'ENDTAB',
    );
  }
  put(0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS');
  for (const [name, h] of [
    ['*Model_Space', '6'],
    ['*Paper_Space', '7'],
  ]) {
    put(
      0,
      'BLOCK',
      5,
      id(),
      330,
      h ?? '',
      100,
      'AcDbEntity',
      8,
      '0',
      100,
      'AcDbBlockBegin',
      2,
      name ?? '',
      70,
      0,
      10,
      0,
      20,
      0,
      30,
      0,
      3,
      name ?? '',
      1,
      '',
    );
    put(0, 'ENDBLK', 5, id(), 330, h ?? '', 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockEnd');
  }
  put(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const entity = (type: string, name: string) => {
    if (++count > dxfLimits.entities)
      throw new Error(`DXF exceeds ${dxfLimits.entities} entities.`);
    put(0, type, 5, id(), 330, '6', 100, 'AcDbEntity', 8, name);
  };
  return {
    put,
    entity,
    finish: () => {
      put(0, 'ENDSEC', 0, 'EOF');
      if (pairs.some((value) => typeof value === 'number' && !Number.isFinite(value)))
        throw new Error('Invalid DXF coordinate.');
      const result = `${pairs.join('\n')}\n`;
      let bytes = result.length;
      // The document is normally ASCII. Layer names in static linework can include Unicode.
      for (const character of result) {
        const code = character.codePointAt(0) ?? 0;
        if (code >= 0x80) bytes += code < 0x800 ? 1 : 2;
      }
      if (bytes > dxfLimits.bytes) throw new Error(`DXF exceeds ${dxfLimits.bytes} bytes.`);
      return result;
    },
  };
}
