import { z } from 'zod';

export const project = { projectId: z.uuid() };
export const version = { ...project, revision: z.number().int().nonnegative() };
export const path = z
  .string()
  .min(1)
  .max(1024)
  .describe('Relative .gerberstudio path within the configured directory');
const libraryPath = z
  .string()
  .min(1)
  .max(1024)
  .describe('Relative .gsaplib backup path within the configured directory');
const libraryId = z.string().regex(/^[a-zA-Z0-9-]{1,100}$/);
const library = z.strictObject({ path: libraryPath, entryId: libraryId, revisionId: libraryId });
const layerId = z.string().min(1).max(128);
const point = z.strictObject({ x: z.number(), y: z.number() });
const layerName = z.string().trim().min(1).max(128).optional();
const offset = z.number().int().nonnegative().optional();
const apertureId = z
  .string()
  .max(24)
  .regex(/^item-\d+$/)
  .describe('Resolved opening ID from find_apertures or inspect_project');
const apertureIds = z
  .array(apertureId)
  .min(1)
  .max(500)
  .refine((ids) => new Set(ids).size === ids.length, 'Aperture IDs must be unique.');
const areaReductionPercent = z
  .number()
  .gt(0)
  .lt(100)
  .describe(
    'Percentage of the original aperture area to remove. A value of 5 keeps 95% of its area, with uniform linear scale sqrt(0.95).',
  );
export const edit = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('create_rectangle'),
    originMm: point.describe('Lower-left corner in shared board coordinates'),
    widthMm: z.number().positive(),
    heightMm: z.number().positive(),
    layerName,
  }),
  z.strictObject({
    kind: z.literal('create_circle'),
    centreMm: point.describe('Centre in shared board coordinates'),
    radiusMm: z.number().positive(),
    layerName,
  }),
  z.strictObject({
    kind: z.literal('reduce_aperture_area'),
    layerId,
    apertureId,
    areaReductionPercent,
  }),
  z.strictObject({
    kind: z.literal('reduce_aperture_area_batch'),
    layerId,
    apertureIds,
    areaReductionPercent,
  }),
  z.strictObject({
    kind: z.literal('apply_library_pattern'),
    layerId,
    apertureIds,
    library,
    rotationDegrees: z
      .number()
      .min(-360)
      .max(360)
      .optional()
      .describe(
        'Anticlockwise rotation in board coordinates about the library anchor. Defaults to zero.',
      ),
  }),
  z.strictObject({
    kind: z.literal('apply_stencil_preset'),
    layerId,
    apertureIds,
    library,
  }),
]);
type Edit = z.infer<typeof edit>;
export type DrawingEdit = Extract<Edit, { kind: 'create_circle' | 'create_rectangle' }>;
export type ApertureEdit = Exclude<Edit, DrawingEdit>;
export type { Edit };

export const aperturePage = z.strictObject({ layerId, offset });

const range = z
  .strictObject({ min: z.number().nonnegative(), max: z.number().nonnegative() })
  .refine(({ min, max }) => min <= max, 'Minimum must be at most the maximum.');
export const apertureFilters = z.strictObject({
  widthMm: range.optional().describe('Inclusive range for the board X span'),
  heightMm: range.optional().describe('Inclusive range for the board Y span'),
  areaMm2: range.optional(),
  shape: z.enum(['circle', 'rectangle', 'other']).optional(),
  dcode: z
    .number()
    .int()
    .min(10)
    .optional()
    .describe('Layer-local D-code with retained source provenance'),
});
export type ApertureFilters = z.infer<typeof apertureFilters>;

export const librarySearch = z.strictObject({
  path: libraryPath,
  query: z.string().trim().max(256).optional(),
  kind: z.enum(['pattern', 'stencil_preset']).optional(),
  entryId: libraryId
    .optional()
    .describe('List all revisions of this entry. Otherwise search current revisions.'),
  offset,
});
export type LibrarySearch = z.infer<typeof librarySearch>;
