import {
  type BoundaryEdge,
  boundaryEdges,
  containsPoint,
  type GeometryDocument,
  selectionItems,
} from '@gerber-studio/geometry';
import type { BoundsMm, PointMm } from '@gerber-studio/shared';
import { closestEdges } from '../viewer/clearance';
import { validateStencilRelease } from './stencil-release';

// User/manufacturer limits are inputs, not an asserted universal stencil process specification.
export interface StencilProfile {
  readonly thicknessMm?: number;
  readonly minimumAreaRatio?: number;
  readonly minimumWebMm: number;
  readonly minimumOpeningMm: number;
  readonly minimumAreaMm2: number;
  readonly minimumCornerDegrees: number;
  readonly minimumEdgeMm: number;
  readonly blank: BoundsMm | null;
}
export const defaultStencilProfile: StencilProfile = {
  thicknessMm: 0.1,
  minimumAreaRatio: 0.66,
  minimumWebMm: 0.2,
  minimumOpeningMm: 0.2,
  minimumAreaMm2: 0.04,
  minimumCornerDegrees: 30,
  minimumEdgeMm: 2,
  blank: null,
};
export interface StencilFinding {
  readonly kind: 'web' | 'opening' | 'area' | 'corner' | 'edge';
  readonly ids: readonly string[];
  readonly point: PointMm;
  readonly value: number;
  readonly limit: number;
  readonly uncertainty: number;
  readonly severity: 'warning' | 'uncertain';
  readonly message: string;
}
export interface StencilReport {
  readonly findings: readonly StencilFinding[];
  readonly complete: boolean;
  readonly checkedItems: number;
  readonly note: string;
}
export function validateStencilProfile(profile: StencilProfile) {
  // Earlier local profiles have no release settings; default them without accepting invalid present fields.
  validateStencilRelease({
    thicknessMm: profile.thicknessMm === undefined ? 0.1 : profile.thicknessMm,
    minimumAreaRatio: profile.minimumAreaRatio === undefined ? 0.66 : profile.minimumAreaRatio,
  });
  if (
    ![
      profile.minimumWebMm,
      profile.minimumOpeningMm,
      profile.minimumAreaMm2,
      profile.minimumEdgeMm,
    ].every((v) => Number.isFinite(v) && v >= 0 && v <= 1000000) ||
    !Number.isFinite(profile.minimumCornerDegrees) ||
    profile.minimumCornerDegrees < 0 ||
    profile.minimumCornerDegrees > 180
  )
    throw new Error('Stencil limits must be finite and non-negative; corner angle must be 0–180°.');
  const b = profile.blank;
  if (
    b &&
    (![b.min.x, b.min.y, b.max.x, b.max.y].every(
      (v) => Number.isFinite(v) && Math.abs(v) <= 1000000,
    ) ||
      b.min.x >= b.max.x ||
      b.min.y >= b.max.y)
  )
    throw new Error('Blank requires finite world bounds and positive width/height.');
}
class CheckBudget extends Error {}

// Analytic finite line/arc boundary separations; no convex-hull or bounds-only claim of a narrow web.
// Non-adjacent same-loop pairs also detect concave metal notches. Corner taper is reported separately.
export function checkStencil(
  document: GeometryDocument,
  profile: StencilProfile,
  maxWork = 2000000,
): StencilReport {
  validateStencilProfile(profile);
  const items = selectionItems(document),
    findings: StencilFinding[] = [];
  let work = 0;
  const started = Date.now(),
    findingKeys = new Map<string, number>();
  const budget = (amount = 1) => {
    work += amount;
    if (work > maxWork || findings.length >= 1000 || Date.now() - started > 15000)
      throw new CheckBudget('Check budget exceeded; partial findings only.');
  };
  const add = (
    kind: StencilFinding['kind'],
    ids: readonly string[],
    point: PointMm,
    value: number,
    limit: number,
    uncertainty: number,
    message: string,
  ) => {
    if (limit > 0 && value - uncertainty < limit) {
      const key = `${kind}-${ids.join(',')}-${point.x}-${point.y}`;
      const old = findingKeys.get(key);
      if (old !== undefined && (findings[old]?.value ?? Infinity) <= value) return;
      const finding: StencilFinding = {
        kind,
        ids,
        point,
        value,
        limit,
        uncertainty,
        severity: value + uncertainty < limit ? 'warning' : 'uncertain',
        message,
      };
      if (old === undefined) {
        findingKeys.set(key, findings.length);
        findings.push(finding);
      } else findings[old] = finding;
    }
  };
  const edges = items.flatMap((item) =>
    item.geometry.contours.flatMap((contour, loop) => {
      const boundary = boundaryEdges(contour);
      return boundary.map((edge, index) => ({ edge, item, loop, index, count: boundary.length }));
    }),
  );
  const tangent = (edge: BoundaryEdge, end: boolean): PointMm => {
    if (!edge.arc) {
      const dx = edge.end.x - edge.start.x,
        dy = edge.end.y - edge.start.y,
        length = Math.hypot(dx, dy);
      return { x: dx / length, y: dy / length };
    }
    const angle = edge.arc.startAngle + (end ? edge.arc.sweep : 0),
      sign = Math.sign(edge.arc.sweep);
    return { x: -sign * Math.sin(angle), y: sign * Math.cos(angle) };
  };
  try {
    if (edges.length > 20000)
      throw new CheckBudget('More than 20000 boundaries; checks incomplete.');
    for (const item of items) {
      budget();
      const uncertainty = item.uncertaintyMm;
      add(
        'area',
        [item.id],
        item.centre,
        item.geometry.areaMm2,
        profile.minimumAreaMm2,
        item.perimeter * uncertainty + item.geometry.contours.length * Math.PI * uncertainty ** 2,
        'Opening area below limit',
      );
      const span = Math.min(
        item.bounds.max.x - item.bounds.min.x,
        item.bounds.max.y - item.bounds.min.y,
      );
      add(
        'opening',
        [item.id],
        item.centre,
        span,
        profile.minimumOpeningMm,
        2 * uncertainty,
        'Opening world-axis span below limit',
      );
      if (profile.blank) {
        const b = profile.blank;
        const clearance = Math.min(
          item.bounds.min.x - b.min.x,
          item.bounds.min.y - b.min.y,
          b.max.x - item.bounds.max.x,
          b.max.y - item.bounds.max.y,
        );
        add(
          'edge',
          [item.id],
          item.centre,
          clearance,
          profile.minimumEdgeMm || Number.MIN_VALUE,
          uncertainty,
          clearance < 0 ? 'Opening extends outside blank' : 'Opening near blank edge',
        );
      }
      for (const contour of item.geometry.contours) {
        const boundary = boundaryEdges(contour);
        if (contour.kind === 'circle') {
          add(
            'opening',
            [item.id],
            contour.centre,
            2 * contour.radius,
            profile.minimumOpeningMm,
            2 * uncertainty,
            'Circular boundary diameter below limit',
          );
          continue;
        }
        for (let i = 0; i < boundary.length; i++) {
          budget();
          const before = boundary[(i + boundary.length - 1) % boundary.length],
            after = boundary[i];
          if (!before || !after) continue;
          const a = tangent(before, true),
            b = tangent(after, false);
          const angle =
            (Math.acos(Math.max(-1, Math.min(1, -a.x * b.x - a.y * b.y))) * 180) / Math.PI;
          // Approximate contours cannot establish an original smooth curve's corner angle.
          if (!document.approximated)
            add(
              'corner',
              [item.id],
              after.start,
              angle,
              profile.minimumCornerDegrees,
              0,
              'Sharp boundary corner',
            );
        }
      }
    }
    for (let i = 0; i < edges.length; i++)
      for (let j = i + 1; j < edges.length; j++) {
        budget();
        const a = edges[i],
          b = edges[j];
        if (!a || !b) continue;
        const sameItem = a.item.id === b.item.id;
        if (
          sameItem &&
          a.loop === b.loop &&
          (Math.abs(a.index - b.index) === 1 || Math.abs(a.index - b.index) === a.count - 1)
        )
          continue;
        const pair = closestEdges(a.edge, b.edge),
          uncertainty = a.item.uncertaintyMm + b.item.uncertaintyMm;
        if (
          (sameItem && pair.distance <= 0.000001) ||
          pair.distance - uncertainty >=
            Math.max(profile.minimumWebMm, sameItem ? profile.minimumOpeningMm : 0)
        )
          continue;
        if (!sameItem && pair.distance <= 0.000001) {
          add(
            'web',
            [a.item.id, b.item.id],
            pair.a,
            pair.distance,
            profile.minimumWebMm,
            uncertainty,
            'Touching openings leave no metal web',
          );
          continue;
        }
        const point = { x: (pair.a.x + pair.b.x) / 2, y: (pair.a.y + pair.b.y) / 2 };
        budget(edges.length);
        const opening = containsPoint(document, point);
        if (sameItem && opening)
          add(
            'opening',
            [a.item.id],
            point,
            pair.distance,
            profile.minimumOpeningMm,
            uncertainty,
            'Narrow opening between non-adjacent boundaries',
          );
        else if (!opening) {
          // A web witness must remain in metal along its complete segment, not cross an intervening aperture.
          const witness: BoundaryEdge = { start: pair.a, end: pair.b, arc: null };
          let crossed = false;
          for (const candidate of edges) {
            budget();
            const hit = closestEdges(witness, candidate.edge);
            if (
              hit.distance < 1e-9 &&
              Math.hypot(hit.a.x - pair.a.x, hit.a.y - pair.a.y) > 1e-6 &&
              Math.hypot(hit.a.x - pair.b.x, hit.a.y - pair.b.y) > 1e-6
            ) {
              crossed = true;
              break;
            }
          }
          if (!crossed)
            add(
              'web',
              sameItem ? [a.item.id] : [a.item.id, b.item.id],
              point,
              pair.distance,
              profile.minimumWebMm,
              uncertainty,
              'Narrow metal web between boundaries',
            );
        }
      }
    return {
      findings,
      complete: true,
      checkedItems: items.length,
      note: `${profile.blank ? '' : 'Blank-edge checks skipped: define a blank. '}${document.approximated ? 'Corner checks skipped on approximated geometry. ' : ''}Boundary checks exclude adjacent-edge taper; use corner findings too. These checks are not a complete manufacturing certification.`,
    };
  } catch (error) {
    if (!(error instanceof CheckBudget)) throw error;
    return { findings, complete: false, checkedItems: items.length, note: error.message };
  }
}
