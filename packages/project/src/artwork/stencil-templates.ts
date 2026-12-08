import type { GeometryDocument } from '@gerber-studio/geometry';
import { validateDocument } from '../project/geometry-admission.js';
import { type StencilProfileSnapshot, validateProfileSnapshot } from './stencil-analysis.js';
import { isDirectionalShape } from './stencil-directional.js';
import { type ApertureEdit, type ApertureFrame, validateApertureEdit } from './stencil-shapes.js';

// Templates intentionally exclude board IDs, copper pairing and per-occurrence world directions.
// All custom material/profile dependencies are embedded snapshots; source revision IDs are provenance only.
export interface StencilTemplate {
  readonly version: 1;
  readonly edit: ApertureEdit;
  readonly frame: ApertureFrame;
  readonly profile: StencilProfileSnapshot;
  // A relative facing can be reapplied after the new pairs have been validated.
  readonly facing?: 'inward' | 'outward';
  readonly customer: string;
  readonly family: string;
  readonly customRevision?: { readonly entryId: string; readonly revisionId: string };
}
export function validateStencilTemplate(value: unknown): asserts value is StencilTemplate {
  const t = value as StencilTemplate;
  if (
    t?.version !== 1 ||
    !t.frame ||
    !['world', 'local'].includes(t.frame.axes) ||
    !Number.isFinite(t.frame.angleDegrees) ||
    (t.facing !== undefined && t.facing !== 'inward' && t.facing !== 'outward') ||
    ![t.customer, t.family].every((v) => typeof v === 'string' && v.length <= 160)
  )
    throw new Error('Invalid stencil template.');
  validateApertureEdit(t.edit);
  if (t.facing !== undefined && (t.edit.kind !== 'shape' || !isDirectionalShape(t.edit.shape)))
    throw new Error('Preset facing requires a directional aperture shape.');
  validateProfileSnapshot(t.profile);
  if (t.edit.kind === 'shape' && t.edit.pattern) validateDocument(t.edit.pattern);
  if (
    t.customRevision &&
    ![t.customRevision.entryId, t.customRevision.revisionId].every(
      (v) => typeof v === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(v),
    )
  )
    throw new Error('Invalid custom shape revision pin.');
}
export function templateExample(geometry: GeometryDocument): GeometryDocument {
  const { sourceOperations: _source, ...material } = geometry;
  return validateDocument(structuredClone({ ...material, shapes: [] }));
}
