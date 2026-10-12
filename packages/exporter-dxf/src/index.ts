import type { Contour, GeometryDocument } from '@gerber-studio/geometry';

export interface DxfOptions {
  readonly mode?: 'outlines' | 'filled';
  readonly units?: 'mm' | 'in';
}
export interface DxfLayer {
  readonly displayName: string;
  readonly geometry: GeometryDocument | null;
  readonly visible: boolean;
  readonly colour?: string;
}
// Sanitise display names for DXF's layer-name rules and return unique case-insensitive names in input order;
// reserved layer names are skipped.
export function dxfLayerNames(layers: readonly DxfLayer[]): string[] {
  const used = new Set(['0', 'defpoints']);
  return layers.map((layer) => {
    const base =
      Array.from(layer.displayName)
        .filter((c) => {
          const code = c.codePointAt(0) ?? 0;
          return code >= 32 && code < 127 && !'<>/\\":;?*|,=`'.includes(c);
        })
        .join('')
        .trim()
        .slice(0, 180) || 'Layer';
    let name = base,
      suffix = 1;
    while (used.has(name.toLowerCase())) name = `${base}_${++suffix}`;
    used.add(name.toLowerCase());
    return name;
  });
}
/** R2013 model-space boundaries and odd-parity solid HATCH use the same resolved contours. */
// Export visible resolved layers to R2013 DXF; coordinates are scaled from world millimetres to the selected
// drawing units, and an empty visible set is an error.
export function exportDxfLayers(layers: readonly DxfLayer[], options: DxfOptions = {}): string {
  const mode = options.mode ?? 'outlines',
    units = options.units ?? 'mm';
  if (!['outlines', 'filled'].includes(mode) || !['mm', 'in'].includes(units))
    throw new Error('Invalid DXF settings.');
  const visible = layers.filter((layer) => layer.visible && layer.geometry?.boundsMm);
  if (!visible.length) throw new Error('No artwork to export.');
  const names = dxfLayerNames(visible),
    scale = units === 'in' ? 1 / 25.4 : 1;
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
  put(0, 'TABLE', 2, 'LAYER', 5, '3', 330, '0', 100, 'AcDbSymbolTable', 70, visible.length + 1);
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
    const colour = visible[index - 1]?.colour;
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
  const entity = (type: string, name: string) =>
    put(0, type, 5, id(), 330, '6', 100, 'AcDbEntity', 8, name);
  // Encode circles as two semicircles with the same signed unit bulge; depth parity sets winding for holes.
  const vertices = (contour: Contour) =>
    contour.kind === 'path'
      ? contour.vertices
      : [
          [contour.centre.x + contour.radius, contour.centre.y, contour.depth % 2 ? -1 : 1],
          [contour.centre.x - contour.radius, contour.centre.y, contour.depth % 2 ? -1 : 1],
        ];
  for (const [index, layer] of visible.entries()) {
    const geometry = layer.geometry,
      name = names[index];
    if (!geometry || !name) throw new Error('Missing layer geometry.');
    if (mode === 'filled') {
      entity('HATCH', name);
      put(
        100,
        'AcDbHatch',
        10,
        0,
        20,
        0,
        30,
        0,
        210,
        0,
        220,
        0,
        230,
        1,
        2,
        'SOLID',
        70,
        1,
        71,
        0,
        91,
        geometry.contours.length,
      );
      for (const contour of geometry.contours) {
        const points = vertices(contour);
        // HATCH path flags mark depth-zero boundaries external and depth-one boundaries outermost; deeper
        // loops use parity nesting for islands and holes.
        const flags = 2 | (contour.depth === 0 ? 1 : contour.depth === 1 ? 16 : 0);
        put(92, flags, 72, 1, 73, 1, 93, points.length);
        for (const [x = 0, y = 0, bulge = 0] of points)
          put(10, x * scale, 20, y * scale, 42, bulge);
        put(97, 0);
      }
      put(75, 0, 76, 1, 98, 0);
    } else
      for (const contour of geometry.contours) {
        entity(contour.kind === 'circle' ? 'CIRCLE' : 'LWPOLYLINE', name);
        if (contour.kind === 'circle')
          put(
            100,
            'AcDbCircle',
            10,
            contour.centre.x * scale,
            20,
            contour.centre.y * scale,
            30,
            0,
            40,
            contour.radius * scale,
          );
        else {
          put(100, 'AcDbPolyline', 90, contour.vertices.length, 70, 1);
          for (const [x, y, bulge] of contour.vertices)
            put(10, x * scale, 20, y * scale, 42, bulge);
        }
      }
  }
  put(0, 'ENDSEC', 0, 'EOF');
  if (pairs.some((value) => typeof value === 'number' && !Number.isFinite(value)))
    throw new Error('Invalid DXF coordinate.');
  return `${pairs.join('\n')}\n`;
}
export function exportDxf(geometry: GeometryDocument, options: DxfOptions = {}): string {
  return exportDxfLayers([{ displayName: 'Artwork', geometry, visible: true }], options);
}
