import { gerberOptions, importLimits } from '../import/config';
import { centroidLimits } from '../pick-and-place/model';

// Resource bounds follow root gerber.config.ts, so increasing import policy also permits project round-trips.
// The on-disk schema is deliberately separate from React/runtime types. Unknown optional fields are
// preserved, while every field used by the application has a bounded, explicit contract.
type Schema = Record<string, unknown>;
const text = { type: 'string', maxLength: importLimits.bytes };
// Dimensions, angles and provenance transforms have different physical ranges. Keep a finite numerical
// envelope here; authoritative world bounds are checked against the geometry engine's clipping range.
const number = { type: 'number', minimum: -1e20, maximum: 1e20 };
const positive = { ...number, exclusiveMinimum: 0 };
const nonnegative = { ...number, minimum: 0 };
const integer = {
  type: 'integer',
  minimum: 0,
  maximum: Math.max(importLimits.bytes, gerberOptions.maxCommands ?? 20_000),
};
const boolean = { type: 'boolean' };
const choices = (...values: (string | null)[]): Schema => ({ enum: values });
const array = (
  items: Schema,
  maxItems = gerberOptions.maxGeometryVertices ?? 200_000,
  minItems = 0,
): Schema => ({
  type: 'array',
  items,
  maxItems,
  minItems,
});
const object = (
  properties: Record<string, Schema>,
  required = Object.keys(properties),
): Schema => ({ type: 'object', properties, required, additionalProperties: true });
const nullable = (schema: Schema): Schema => ({ anyOf: [schema, { type: 'null' }] });
const point = object({ x: number, y: number });
const bounds = object({ min: point, max: point });
const span = object(
  Object.fromEntries(
    ['startOffset', 'endOffset', 'startLine', 'startColumn', 'endLine', 'endColumn'].map((key) => [
      key,
      integer,
    ]),
  ),
);
const attributes = { type: 'object', additionalProperties: array(text, 1000) };
const metadata = object(
  {
    flash: object({
      origin: point,
      mirror: choices('N', 'X', 'Y', 'XY'),
      rotation: number,
      scale: positive,
    }),
    blockFlashOrigin: point,
    blockPath: array(object({ index: integer, origin: point }, ['index']), 16, 1),
    arcDraw: object({ start: point, end: point, offset: point, clockwise: { type: 'boolean' } }),
    routPath: integer,
    span,
    polarity: choices('dark', 'clear'),
    aperture: nullable({ type: 'integer', minimum: 10, maximum: 2_147_483_647 }),
    apertureAttributes: attributes,
    objectAttributes: attributes,
    contained: array({ $ref: '#/$defs/metadata' }, 10_000),
    definition: object(
      { template: text, modifiers: array(text, 1000), units: choices('mm', 'in'), raw: text, span },
      ['template', 'modifiers', 'units', 'raw'],
    ),
    transform: object({ mirror: choices('N', 'X', 'Y', 'XY'), rotation: number, scale: positive }),
  },
  ['span', 'polarity', 'aperture', 'apertureAttributes', 'objectAttributes'],
);
const vertices = array(
  { type: 'array', items: number, minItems: 3, maxItems: 3 },
  gerberOptions.maxGeometryVertices,
  2,
);
const contour = {
  oneOf: [
    object(
      {
        kind: { const: 'circle' },
        centre: point,
        radius: positive,
        depth: integer,
        approximated: { const: true },
      },
      ['kind', 'centre', 'radius', 'depth'],
    ),
    object({ kind: { const: 'path' }, vertices, depth: integer, approximated: { const: true } }, [
      'kind',
      'vertices',
      'depth',
    ]),
  ],
};
const shape = {
  oneOf: [
    object({ kind: { const: 'circle' }, centre: point, radius: nonnegative }),
    object({ kind: { const: 'rectangle' }, centre: point, width: positive, height: positive }),
    object({ kind: { const: 'capsule' }, start: point, end: point, radius: positive }),
    object({
      kind: { const: 'arcStroke' },
      centre: point,
      startAngle: number,
      sweep: number,
      trackRadius: positive,
      radius: positive,
    }),
    object({ kind: { const: 'region' }, contours: array(vertices) }),
    object({ kind: { const: 'compound' }, contours: array(contour), approximated: boolean }, [
      'kind',
      'contours',
    ]),
  ],
};
const geometry = object(
  {
    shapes: array(shape),
    contours: array(contour),
    contourParents: array(nullable(integer)),
    boundsMm: nullable(bounds),
    areaMm2: { type: 'number', minimum: 0, maximum: 1e20 },
    holes: integer,
    components: integer,
    toleranceMm: nonnegative,
    approximated: boolean,
    negativeImage: boolean,
    gerberAnchors: array(
      object(
        {
          contour: integer,
          point,
          apertureAttributes: attributes,
          objectAttributes: attributes,
          provenance: object({
            span,
            aperture: nullable({ type: 'integer', minimum: 10, maximum: 2147483647 }),
            nonFlash: boolean,
          }),
          custom: { const: true },
        },
        ['contour', 'point'],
      ),
    ),
    // There is at most one preview hairline per source command.
    previewHairlines: array(
      object({ start: point, end: point }),
      gerberOptions.maxCommands ?? 20_000,
    ),
    gerberProfilePaths: array(vertices),
    sourceOperations: array(
      object({ shape, metadata: { $ref: '#/$defs/metadata' }, polarity: choices('dark', 'clear') }),
    ),
  },
  [
    'shapes',
    'contours',
    'boundsMm',
    'areaMm2',
    'holes',
    'components',
    'toleranceMm',
    'approximated',
  ],
);
const reference = {
  type: 'string',
  pattern: '^(sources/[a-f0-9]{64}\\.(gbr|bin|svg|drl)|geometry/[a-f0-9]{64}\\.json)$',
};
const replacement = object({
  id: text,
  name: text,
  enabled: boolean,
  removalMask: reference,
  inserted: reference,
  inputGeometry: reference,
  recipe: { type: 'string', pattern: '^recipes/[a-f0-9]{64}\\.json$' },
});
// Editable operands have their own bounded schema; saved resolved contours remain preview/export authority.
const drawingPrimitive = {
  oneOf: [
    object({
      kind: choices('line', 'polyline'),
      points: array(point, 2048, 2),
      width: positive,
      closed: boolean,
    }),
    object({
      kind: { const: 'rectangle' },
      origin: point,
      width: positive,
      height: positive,
      angle: number,
    }),
    object({ kind: { const: 'circle' }, centre: point, radius: positive }),
    object({
      kind: { const: 'polygon' },
      centre: point,
      radius: positive,
      sides: { type: 'integer', minimum: 3, maximum: 256 },
      angle: number,
    }),
  ],
};
const rectangularArray = object({
  kind: { const: 'rectangular' },
  rows: { type: 'integer', minimum: 1, maximum: 512 },
  columns: { type: 'integer', minimum: 1, maximum: 512 },
  rowPitch: number,
  columnPitch: number,
  angle: number,
});
const drawingArray = {
  oneOf: [
    rectangularArray,
    object({
      kind: { const: 'polar' },
      count: { type: 'integer', minimum: 1, maximum: 512 },
      centre: point,
      sweep: { type: 'number', minimum: -360, maximum: 360 },
      rotateItems: boolean,
    }),
  ],
};
const drawing = object(
  {
    id: { type: 'string', minLength: 1, maxLength: 128 },
    enabled: boolean,
    polarity: choices('dark', 'clear'),
    primitive: drawingPrimitive,
    array: drawingArray,
  },
  ['id', 'enabled', 'polarity', 'primitive'],
);
const layer = object(
  {
    id: { type: 'string', minLength: 1, maxLength: 128 },
    sourceName: text,
    displayName: text,
    archivePath: text,
    classification: text,
    classificationSource: choices('attribute', 'content', 'filename', 'manual', 'unknown'),
    source: reference,
    sourceFormat: choices('gerber', 'svg', 'excellon'),
    sourceUnits: choices('mm', 'in', null),
    attributes,
    interpretationOptions: { type: 'object' },
    diagnostics: array(
      object({ severity: choices('error', 'warning', 'info'), code: text, message: text, span }, [
        'severity',
        'code',
        'message',
      ]),
      gerberOptions.maxCommands,
    ),
    state: choices('ready', 'error'),
    geometry: nullable(reference),
    visible: boolean,
    viewMode: choices('filled', 'outlines'),
    colour: { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' },
    opacity: { type: 'number', minimum: 0, maximum: 1 },
    artworkEdited: boolean,
    artworkReplacementBase: nullable(reference),
    artworkReplacements: array(replacement, 32),
    drawingBase: nullable(reference),
    drawings: array(drawing, 128),
    objectMetadata: array({ $ref: '#/$defs/metadata' }),
  },
  [
    'id',
    'sourceName',
    'displayName',
    'source',
    'sourceUnits',
    'attributes',
    'diagnostics',
    'state',
    'geometry',
    'visible',
    'colour',
    'opacity',
    'artworkReplacements',
  ],
);
const camera = object({
  centre: point,
  pixelsPerMm: { type: 'number', minimum: 1e-6, maximum: 1e6 },
});
const target = object({ point, label: text, pickKey: nullable(text) });
const clearance = object({
  a: point,
  b: point,
  distance: nonnegative,
  relation: choices('gap', 'overlap', 'contact'),
  uncertaintyMm: nonnegative,
});
const viewer = object({
  camera,
  pins: array(
    object({
      id: integer,
      label: text,
      kind: choices('point', 'centre', 'clearance'),
      targets: { ...array(target, 2, 2) },
      clearance: nullable(clearance),
    }),
    100,
  ),
});
const settings = object({
  svgMode: choices('artwork', 'outlines'),
  svgUnits: choices('mm', 'in'),
  dxfMode: choices('outlines', 'filled'),
  dxfUnits: choices('mm', 'in'),
  batchFormat: choices('svg', 'dxf', 'pdf', 'gbr'),
  arrangement: choices('individual', 'grouped'),
  pdf: object({
    mode: choices('artwork', 'outlines'),
    pageSize: choices('artwork', 'a4', 'a3'),
    orientation: choices('portrait', 'landscape'),
    scale: choices('actual', 'fit'),
    marginMm: nonnegative,
    strokeWidthMm: positive,
  }),
});
const transform = object({ angle: number, translation: point });
// Recipes are parsed again when Adjust is used. Validate that nested payload here rather than trusting
// an opaque JSON string which could fail much later after the project has replaced the current board.
const recipe = object({
  text,
  filename: text,
  units: choices('mm', 'in', 'header'),
  layers: array(text, 1000),
  referenceIds: array(text, 64),
  instances: array(
    object(
      {
        itemIds: array(text, 64),
        correspondence: array(text, 64),
        transform,
        residualMm: nonnegative,
        ambiguous: boolean,
        orientationDegrees: number,
      },
      ['itemIds', 'correspondence', 'transform', 'residualMm', 'ambiguous'],
    ),
    10_000,
  ),
  alignment: object({
    mode: choices('centre', 'origin', 'anchor', 'twoPoint'),
    sourceA: point,
    sourceB: point,
    targetA: point,
    targetB: point,
    angleDegrees: number,
    offset: point,
    mirrorX: boolean,
  }),
  boundary: nullable(bounds),
  minimumWebMm: nonnegative,
});
// Format is optional for existing DXF recipes, but unknown formats must fail before project publication.
// Explicit DXF interpretation is durable; older recipes keep strict nesting.
(recipe.properties as Record<string, Schema>).dxfSettings = object(
  {
    mode: choices('nested', 'openings'),
    types: array(text, 100, 1),
    indices: array(integer, 10000),
  },
  ['mode', 'types'],
);
(recipe.properties as Record<string, Schema>).format = choices('dxf', 'svg', 'gbr');
(recipe.properties as Record<string, Schema>).interpretationOptions = { type: 'object' };
(recipe.properties as Record<string, Schema>).libraryPattern = geometry;
// The semantic validator checks target ownership and supported edit parameters before publication.
(recipe.properties as Record<string, Schema>).stencilBatch = { type: 'object' };
(recipe.properties as Record<string, Schema>).stencil = { type: 'object' };
(recipe.properties as Record<string, Schema>).libraryDcode = object({
  key: text,
  indices: array(integer, 1000, 1),
  anchor: point,
  flashesOnly: boolean,
});
const centroidText = { type: 'string', minLength: 1, maxLength: centroidLimits.fieldLength };
const centroidCoordinate = {
  type: 'number',
  minimum: -centroidLimits.coordinateMm,
  maximum: centroidLimits.coordinateMm,
};
const centroidSets = array(
  object({
    id: centroidText,
    name: centroidText,
    visible: boolean,
    points: array(
      object({
        designator: centroidText,
        position: object({ x: centroidCoordinate, y: centroidCoordinate }),
        angle: nullable({ type: 'number', minimum: 0, exclusiveMaximum: 360 }),
        fields: array(object({ label: centroidText, value: centroidText }), centroidLimits.fields),
      }),
      centroidLimits.rows,
      1,
    ),
  }),
  centroidLimits.files,
);
const manifest = object({
  format: { const: 'gerber-studio-project' },
  version: { const: 1 },
  worldUnits: { const: 'mm' },
  axis: { const: 'Y-up' },
  requiredFeatures: array(text, 32),
  layers: array(layer, importLimits.files),
  selected: nullable(text),
  settings,
  viewer,
  interpretationOptions: { type: 'object' },
  extensions: { type: 'object' },
});
// Older manifests omit centroids. The codec checks the capability when a saved set is present.
(manifest.properties as Record<string, Schema>).centroidSets = centroidSets;
export const projectSchemas = {
  validGeometry: { ...geometry, $defs: { metadata } },
  validRecipe: { ...recipe, $defs: { metadata } },
  validManifest: { ...manifest, $defs: { metadata } },
};
