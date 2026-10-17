import { bulgeArc, type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import {
  checkStencil,
  defaultStencilProfile,
  type StencilProfile,
  type StencilReport,
  validateStencilProfile,
} from './stencil-checks';
import { gridMeasures } from './stencil-grid';
import type { StencilModification } from './stencil-modifications';
import { analyseStencilRelease, type StencilReleaseReport } from './stencil-release';

// This is an immutable project/recipe snapshot, independent of later browser-local profile edits.
export interface StencilProfileSnapshot {
  readonly version: 1;
  readonly name: string;
  readonly revision: number;
  readonly limits: StencilProfile;
}
export const defaultProfileSnapshot: StencilProfileSnapshot = {
  version: 1,
  name: 'Custom',
  revision: 1,
  limits: defaultStencilProfile,
};
export function validateProfileSnapshot(p: StencilProfileSnapshot): void {
  if (
    p?.version !== 1 ||
    typeof p.name !== 'string' ||
    !p.name.trim() ||
    p.name.length > 80 ||
    !Number.isSafeInteger(p.revision) ||
    p.revision < 1
  )
    throw new Error('Invalid stencil profile snapshot.');
  validateStencilProfile(p.limits);
}
// Only exact circles, orthogonal rectangles and analytic obrounds have this documented width definition.
// Arbitrary contours, rings and approximations cannot safely infer print aspect ratio from their bounds.
export function regularWidth(document: GeometryDocument): number | null {
  if (document.approximated || document.contours.length !== 1) return null;
  const c = document.contours[0];
  if (!c) return null;
  if (c.kind === 'circle') return 2 * c.radius;
  const vs = c.vertices;
  if (vs.length !== 4) return null;
  const lengths = vs.map((v, i) => {
    const n = vs[(i + 1) % 4];
    return n ? Math.hypot(n[0] - v[0], n[1] - v[1]) : 0;
  });
  if (vs.every((v) => v[2] === 0)) {
    const right = vs.every((p, i) => {
      const a = vs[(i + 3) % 4],
        b = vs[(i + 1) % 4];
      return (
        a &&
        b &&
        Math.abs((a[0] - p[0]) * (b[0] - p[0]) + (a[1] - p[1]) * (b[1] - p[1])) <=
          1e-8 * Math.max(1, lengths[i] ?? 0)
      );
    });
    return right ? Math.min(...lengths) : null;
  }
  const arcs = vs.flatMap((v, i) => {
    const next = vs[(i + 1) % 4];
    return v[2] && next ? [{ index: i, arc: bulgeArc(v, next) }] : [];
  });
  if (
    arcs.length === 2 &&
    arcs.every((a) => Math.abs(Math.abs(a.arc.sweep) - Math.PI) < 1e-9) &&
    Math.abs((arcs[0]?.index ?? 0) - (arcs[1]?.index ?? 0)) === 2 &&
    Math.abs((arcs[0]?.arc.radius ?? 0) - (arcs[1]?.arc.radius ?? 0)) < 1e-9 &&
    arcs.every(({ index, arc }) => {
      const a = vs[(index + 1) % 4],
        b = vs[(index + 2) % 4];
      if (!a || !b) return false;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]),
        angle = arc.startAngle + arc.sweep,
        sign = Math.sign(arc.sweep);
      return (
        length > 0 &&
        Math.abs(
          (-Math.sin(angle) * sign * (b[0] - a[0]) + Math.cos(angle) * sign * (b[1] - a[1])) /
            length -
            1,
        ) < 1e-8
      );
    })
  )
    return 2 * (arcs[0]?.arc.radius ?? 0);
  return null;
}
export interface StencilMetrics {
  readonly areaMm2: number;
  readonly perimeterMm: number;
  readonly volumeMm3: number;
  readonly aggregateAreaRatio: number | null;
  readonly aspectRatio: number | null;
  readonly aspectDefinition: string;
  readonly release: StencilReleaseReport | null;
  readonly status: string;
  readonly note: string;
}
export function stencilMetrics(
  geometry: GeometryDocument,
  profile: StencilProfileSnapshot,
): StencilMetrics {
  validateProfileSnapshot(profile);
  const thickness = profile.limits.thicknessMm ?? 0.1;
  const area = geometry.areaMm2,
    perimeter = selectionItems(geometry).reduce((sum, item) => sum + item.perimeter, 0),
    width = regularWidth(geometry);
  let release: StencilReleaseReport | null = null,
    note = '';
  try {
    release = analyseStencilRelease(geometry, {
      thicknessMm: thickness,
      minimumAreaRatio: profile.limits.minimumAreaRatio ?? 0.66,
    });
  } catch (error) {
    note = error instanceof Error ? error.message : String(error);
  }
  const statuses = release?.rows.map((r) => r.status) ?? [];
  const status = !release
    ? 'unavailable'
    : statuses.includes('unverified')
      ? 'unverified'
      : statuses.includes('below limit')
        ? 'below limit'
        : statuses.includes('uncertain')
          ? 'uncertain'
          : 'within limit';
  return {
    areaMm2: area,
    perimeterMm: perimeter,
    volumeMm3: area * thickness,
    aggregateAreaRatio: perimeter ? area / (perimeter * thickness) : null,
    aspectRatio: width === null ? null : width / thickness,
    aspectDefinition:
      width === null
        ? 'Unavailable: requires an exact regular circle, rectangle or obround without holes.'
        : 'Local narrow diameter/side divided by uniform foil thickness.',
    release,
    status,
    note,
  };
}
export interface StencilAnalysisRow {
  readonly target: string;
  readonly before: StencilMetrics;
  readonly after: StencilMetrics;
  readonly originalCoveragePercent: number;
  readonly copperCoveragePercent: number | null;
  readonly copperLabel: string | null;
}
export interface StencilAnalysis {
  readonly revision: string;
  readonly profile: StencilProfileSnapshot;
  readonly rows: readonly StencilAnalysisRow[];
  readonly beforeChecks: StencilReport;
  readonly afterChecks: StencilReport;
  readonly complete: boolean;
  readonly skipped: readonly string[];
  readonly gaps: ReturnType<typeof gridMeasures>;
}
// Transport preserves shared geometry identity within a request. Reuse is valid only for the
// same immutable baseline, limits and work budget, including deliberately incomplete results.
export interface StencilBaselineChecks {
  readonly geometry: GeometryDocument;
  readonly limitsKey: string;
  readonly maxCheckWork: number;
  readonly report: StencilReport;
}
export function analyseModification(
  before: GeometryDocument,
  after: GeometryDocument,
  recipe: StencilModification,
  targets: readonly { id: string; input: GeometryDocument; output: GeometryDocument }[],
  maxCheckWork = 2000000,
  baseline?: StencilBaselineChecks,
): StencilAnalysis {
  const profile = structuredClone(recipe.profile ?? defaultProfileSnapshot);
  validateProfileSnapshot(profile);
  const rows = targets.map((row) => {
    const copper = recipe.copper?.find((p) => p.target === row.id);
    return {
      target: row.id,
      before: stencilMetrics(row.input, profile),
      after: stencilMetrics(row.output, profile),
      originalCoveragePercent: (100 * row.output.areaMm2) / row.input.areaMm2,
      copperCoveragePercent: copper ? (100 * row.output.areaMm2) / copper.geometry.areaMm2 : null,
      copperLabel: copper ? `${copper.layerName} / ${copper.itemId}` : null,
    };
  });
  const beforeChecks =
    baseline?.geometry === before &&
    baseline.limitsKey === JSON.stringify(profile.limits) &&
    baseline.maxCheckWork === maxCheckWork
      ? baseline.report
      : checkStencil(before, profile.limits, maxCheckWork);
  const afterChecks = checkStencil(after, profile.limits, maxCheckWork),
    gaps = gridMeasures(after);
  const skipped = [
    ...(!profile.limits.blank ? ['Blank-edge checks skipped: no rectangular blank.'] : []),
    ...(before.approximated || after.approximated
      ? ['Original-corner checks skipped on approximated geometry.']
      : []),
    ...(rows.some((r) => r.after.aspectRatio === null || r.before.aspectRatio === null)
      ? ['Aspect ratio unavailable for unsupported/non-regular targets.']
      : []),
    ...(rows.some((r) => r.copperCoveragePercent === null)
      ? ['Copper coverage unavailable for unpaired targets.']
      : []),
  ];
  return {
    revision: crypto.randomUUID(),
    profile,
    rows,
    beforeChecks,
    afterChecks,
    gaps,
    complete:
      beforeChecks.complete &&
      afterChecks.complete &&
      gaps.complete &&
      rows.every((r) => r.before.release && r.after.release),
    skipped,
  };
}
