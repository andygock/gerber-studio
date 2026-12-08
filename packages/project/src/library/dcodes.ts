import {
  type Contour,
  type GeometryDocument,
  resolveExposures,
  type Vertex,
} from '@gerber-studio/geometry';
import type { ObjectAttributeSnapshot, PointMm } from '@gerber-studio/shared';
import { carryGerberAnchors } from '../artwork/gerber-anchors.js';
import { combineArtwork, type ReplacementPreview } from '../artwork/replacement.js';
import { gerberOptions } from '../import/config.js';

export interface DcodeTarget {
  readonly key: string;
  readonly aperture: number;
  readonly definition: NonNullable<ObjectAttributeSnapshot['definition']>;
  readonly indices: readonly number[];
  readonly unsupported: number;
}
export interface DcodeSettings {
  readonly key: string;
  readonly indices: readonly number[];
  readonly anchor: PointMm;
  readonly flashesOnly: boolean;
}
export function dcodeTargets(base: GeometryDocument): readonly DcodeTarget[] {
  // Accumulate privately in source order; the published target arrays are read-only.
  const groups = new Map<
    string,
    Omit<DcodeTarget, 'indices' | 'unsupported'> & { indices: number[]; unsupported: number }
  >();
  for (const [index, operation] of (base.sourceOperations ?? []).entries()) {
    const m = operation.metadata;
    if (m.aperture === null || !m.definition) continue;
    const key = `${m.aperture}:${m.definition.span?.startOffset ?? 'external'}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, aperture: m.aperture, definition: m.definition, indices: [], unsupported: 0 };
      groups.set(key, group);
    }
    if (m.flash) group.indices.push(index);
    else group.unsupported++;
  }
  return [...groups.values()];
}
// Standard definitions can rebind across files/D-code numbers. Macro/block dependencies are source-bound
// until a portable semantic dependency fingerprint exists; only the digest, not the board text, is stored.
export async function dcodeFingerprint(
  target: DcodeTarget,
  source: string | Uint8Array,
): Promise<string> {
  const d = target.definition;
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      template: d.template,
      modifiers: d.modifiers,
      units: d.units,
      ...(!['C', 'R', 'O', 'P'].includes(d.template)
        ? { source: typeof source === 'string' ? source : Array.from(source) }
        : {}),
    }),
  );
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
// The anchor is removed in aperture-local mm, then LM mirror, LR rotation and LS scale are inherited.
// Repeat/image placement is already recorded in the final world-mm origin by the interpreter.
function place(
  pattern: GeometryDocument,
  anchor: PointMm,
  flash: NonNullable<ObjectAttributeSnapshot['flash']>,
): readonly Contour[] {
  if (pattern.approximated && flash.scale > 1)
    throw new Error('Cannot enlarge approximated library geometry beyond its saved error budget.');
  const sx = flash.mirror.includes('X') ? -1 : 1,
    sy = flash.mirror.includes('Y') ? -1 : 1;
  const angle = (flash.rotation * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const point = (x: number, y: number) => ({
    x: flash.origin.x + flash.scale * (sx * (x - anchor.x) * c - sy * (y - anchor.y) * s),
    y: flash.origin.y + flash.scale * (sx * (x - anchor.x) * s + sy * (y - anchor.y) * c),
  });
  return pattern.contours.map((contour) =>
    contour.kind === 'circle'
      ? {
          ...contour,
          centre: point(contour.centre.x, contour.centre.y),
          radius: contour.radius * flash.scale,
        }
      : {
          ...contour,
          vertices: contour.vertices.map(([x, y, b]): Vertex => {
            const p = point(x, y);
            return [p.x, p.y, b * sx * sy];
          }),
        },
  );
}
export function previewDcode(
  base: GeometryDocument,
  pattern: GeometryDocument,
  settings: DcodeSettings,
  retainProvenance = false,
): ReplacementPreview {
  if (!base.sourceOperations?.length || base.negativeImage)
    throw new Error(
      'D-code replay requires intact positive-image Gerber source provenance. Reimport the source or use geometry matching.',
    );
  if (
    !pattern.contours.length ||
    !Number.isFinite(settings.anchor.x) ||
    !Number.isFinite(settings.anchor.y)
  )
    throw new Error('Replacement geometry and a finite aperture anchor are required.');
  const target = dcodeTargets(base).find((t) => t.key === settings.key);
  const available = new Set(target?.indices);
  const chosen = new Set(settings.indices);
  if (
    !target ||
    !settings.indices.length ||
    settings.indices.length > 1000 ||
    chosen.size !== settings.indices.length ||
    settings.indices.some((i) => !available.has(i))
  )
    throw new Error('Choose 1–1000 valid flash occurrences from this aperture definition.');
  if (target.unsupported && !settings.flashesOnly)
    throw new Error(
      'This definition also has unsupported draw/block uses. Explicitly choose flashes only.',
    );
  const exposures = base.sourceOperations.map((operation, index) => {
    if (!chosen.has(index)) return operation;
    const flash = operation.metadata.flash;
    if (!flash) throw new Error('Flash placement provenance is unavailable.');
    return {
      metadata: operation.metadata,
      polarity: operation.polarity,
      shape: {
        kind: 'compound' as const,
        contours: place(pattern, settings.anchor, flash),
        approximated: pattern.approximated,
      },
    };
  });
  // Replay the complete ordered sequence; footprint subtraction would erase overlapping retained flashes.
  const resolved = resolveExposures(exposures, gerberOptions.maxExpandedExposures, undefined, {
    maxVertices: gerberOptions.maxGeometryVertices,
  });
  const inherited = Math.max(
    base.approximated ? base.toleranceMm : 0,
    pattern.approximated ? pattern.toleranceMm : 0,
  );
  const geometry = carryGerberAnchors(
    {
      ...resolved,
      shapes: [],
      // Internal source replay keeps placement snapshots only until the complete override chain resolves.
      ...(retainProvenance ? { sourceOperations: exposures } : {}),
      toleranceMm: Math.max(
        base.toleranceMm,
        inherited + (resolved.approximated ? resolved.toleranceMm : 0),
      ),
    },
    [base],
  );
  const difference = (a: GeometryDocument, b: GeometryDocument) =>
    combineArtwork([
      { geometry: a, polarity: 'dark' },
      { geometry: b, polarity: 'clear' },
    ]);
  const removed = difference(base, geometry),
    inserted = difference(geometry, base),
    unchanged = difference(base, removed);
  return {
    geometry,
    removed,
    inserted,
    unchanged,
    removalMask: base,
    sets: chosen.size,
    minimumGapMm: null,
    warnings: [
      ...(target.unsupported
        ? [`Only flashes are replaced; ${target.unsupported} draw/block operands remain unchanged.`]
        : []),
      ...(geometry.approximated
        ? [`Approximate boundaries; recorded tolerance ${geometry.toleranceMm} mm.`]
        : []),
    ],
  };
}
