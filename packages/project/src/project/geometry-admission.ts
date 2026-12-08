import {
  contourArea,
  contourBounds,
  freezeGeometry,
  type GeometryDocument,
  scaledCoordinate,
  unionBounds,
  validateContourParents,
} from '@gerber-studio/geometry';
import { validGeometry } from '../generated/validators.cjs';

const fail = (message: string): never => {
  throw new Error(message);
};

// Shared structural admission for durable project and library geometry; this does not repair topology.
export function validateDocument(value: unknown): GeometryDocument {
  if (!validGeometry(value))
    fail(
      `Invalid saved geometry: ${validGeometry.errors?.[0]?.instancePath || '/'} ${validGeometry.errors?.[0]?.message}.`,
    );
  const document = value as GeometryDocument;
  validateContourParents(document);
  const indices = new Set<number>();
  for (const { contour, point } of document.gerberAnchors ?? []) {
    const boundary = document.contours[contour];
    if (!boundary || boundary.depth % 2 || indices.has(contour))
      fail('Saved Gerber reference must identify one distinct material contour.');
    scaledCoordinate(point.x);
    scaledCoordinate(point.y);
    indices.add(contour);
  }
  for (const vertices of document.gerberProfilePaths ?? []) {
    if (vertices.length < 2) fail('Saved Gerber profile requires a closed path.');
    const contour = { kind: 'path', vertices, depth: 0 } as const;
    const bounds = contourBounds(contour);
    for (const point of [bounds.min, bounds.max]) {
      scaledCoordinate(point.x);
      scaledCoordinate(point.y);
    }
    const area = contourArea(contour);
    if (!(area > 0 && Number.isFinite(area))) fail('Saved Gerber profile encloses no material.');
  }
  // Recompute cheap analytic summaries to catch inconsistent bounds/topology before preview/export.
  // This is structural admission, not a general self-intersection or independent fixture approval.
  const bounds = unionBounds(document.contours.map(contourBounds));
  if (bounds)
    for (const point of [bounds.min, bounds.max]) {
      scaledCoordinate(point.x);
      scaledCoordinate(point.y);
    }
  // Allow floating-point evaluation noise, not a world-coordinate-relative physical repair budget.
  const close = (a: number, b: number) =>
    Math.abs(a - b) <= 1e-9 + 32 * Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b));
  if (
    bounds
      ? !document.boundsMm ||
        !(['min', 'max'] as const).every((side) =>
          (['x', 'y'] as const).every((axis) =>
            close(bounds[side][axis], document.boundsMm?.[side][axis] ?? Number.NaN),
          ),
        )
      : document.boundsMm !== null
  )
    fail('Saved geometry bounds do not match its contours.');
  const area = document.contours.reduce(
    (sum, contour) => sum + (contour.depth % 2 ? -1 : 1) * contourArea(contour),
    0,
  );
  if (
    !close(area, document.areaMm2) ||
    document.holes !== document.contours.filter((contour) => contour.depth % 2 === 1).length ||
    document.components !== document.contours.filter((contour) => contour.depth % 2 === 0).length
  )
    fail('Saved geometry area or topology is inconsistent.');
  return freezeGeometry(document);
}
