import { boundary, type GeometryDocument } from '@gerber-studio/geometry';

/** Minimal R2013 drawing with exact circle/polyline outlines, in millimetres. */
export function exportDxf(geometry: GeometryDocument): string {
  if (!geometry.boundsMm) throw new Error('No artwork to export.');
  const pairs: (string | number)[] = [];
  const put = (...values: (string | number)[]) => pairs.push(...values);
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
    4,
    9,
    '$HANDSEED',
    5,
    'FFFF',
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
  put(
    0,
    'TABLE',
    2,
    'LAYER',
    5,
    '3',
    330,
    '0',
    100,
    'AcDbSymbolTable',
    70,
    1,
    0,
    'LAYER',
    5,
    '4',
    330,
    '3',
    100,
    'AcDbSymbolTableRecord',
    100,
    'AcDbLayerTableRecord',
    2,
    '0',
    70,
    0,
    62,
    7,
    6,
    'CONTINUOUS',
    0,
    'ENDTAB',
  );
  put(0, 'TABLE', 2, 'BLOCK_RECORD', 5, '5', 330, '0', 100, 'AcDbSymbolTable', 70, 2);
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
  put(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS');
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
  for (const shape of geometry.shapes) {
    put(
      0,
      shape.kind === 'circle' ? 'CIRCLE' : 'LWPOLYLINE',
      5,
      id(),
      330,
      '6',
      100,
      'AcDbEntity',
      8,
      '0',
    );
    if (shape.kind === 'circle')
      put(100, 'AcDbCircle', 10, shape.centre.x, 20, shape.centre.y, 30, 0, 40, shape.radius);
    else {
      const vertices = boundary(shape);
      put(100, 'AcDbPolyline', 90, vertices.length, 70, 1);
      for (const [x, y, bulge] of vertices) put(10, x, 20, y, 42, bulge);
    }
  }
  put(0, 'ENDSEC', 0, 'EOF');
  return `${pairs.join('\n')}\n`;
}
