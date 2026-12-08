import { writeFileSync } from 'node:fs';
import { projectSchemas } from '@gerber-studio/project/project/schema';

// Publish the same geometry structure admitted by projects, while keeping archive/storage versions separate.
// Numerical topology and reference integrity still require the runtime validator; JSON Schema is structural.
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: true,
});
const text = (maxLength: number) => ({ type: 'string', maxLength });
const id = { type: 'string', minLength: 1, maxLength: 100, pattern: '^[a-zA-Z0-9-]+$' };
const ref = (name: string) => ({ $ref: `#/$defs/${name}` });
const array = (items: unknown, maxItems: number, minItems = 0) => ({
  type: 'array',
  items,
  maxItems,
  minItems,
});
const geometry = structuredClone(projectSchemas.validGeometry) as Record<string, unknown>;
const defs = geometry.$defs as Record<string, unknown>;
delete geometry.$defs;
const properties = geometry.properties as Record<string, unknown>;
properties.sourceOperations = { type: 'array', maxItems: 0 };
properties.contours = { ...(properties.contours as object), minItems: 1 };
const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'Gerber Studio aperture library records v1',
  ...object({
    id,
    generation: { type: 'integer', minimum: 0 },
    exportedGeneration: { type: 'integer', minimum: -1 },
    entries: array(ref('entry'), 1000),
    rules: array(ref('rule'), 1000),
    extensions: { type: 'object' },
  }),
  $defs: {
    ...defs,
    point: object({
      x: { type: 'number', minimum: -1e9, maximum: 1e9 },
      y: { type: 'number', minimum: -1e9, maximum: 1e9 },
    }),
    geometry,
    revision: object(
      {
        id,
        name: { ...text(160), minLength: 1 },
        notes: text(10000),
        tags: array(text(80), 30),
        created: text(40),
        geometry: ref('geometry'),
        anchor: ref('point'),
        stencil: {
          type: 'object',
          description:
            'Versioned parameterised stencil template; semantic validation requires application support.',
        },
        source: object({ format: { enum: ['gbr', 'dxf', 'svg'] }, filename: text(500) }),
      },
      ['id', 'name', 'notes', 'tags', 'created', 'geometry', 'anchor'],
    ),
    entry: object({ id, current: id, revisions: array(ref('revision'), 5000, 1) }),
    rule: object(
      {
        id,
        name: { ...text(160), minLength: 1 },
        notes: text(10000),
        entryId: id,
        revisionId: id,
        source: ref('geometry'),
        toleranceMm: { type: 'number', exclusiveMinimum: 0, maximum: 10 },
        dcode: object({ fingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' } }),
      },
      ['id', 'name', 'notes', 'entryId', 'revisionId', 'source', 'toleranceMm'],
    ),
  },
};
writeFileSync('docs/aperture-library.schema.json', `${JSON.stringify(schema, null, 2)}\n`);
