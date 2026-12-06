import type { Exposure, Shape } from '@gerber-studio/geometry';
import type { GerberDiagnostic } from '@gerber-studio/gerber-parser';
import type { Attributes, ObjectMetadata } from './apertures.js';
import {
  addExact,
  type ExactCoordinate,
  type ExactPoint,
  exactCoordinateKey,
  exactPointKey,
} from './coordinates.js';

export type CopperPlacement = (
  | { readonly kind: 'flash'; readonly origin: ExactPoint }
  | {
      readonly kind: 'draw';
      readonly start: ExactPoint;
      readonly end: ExactPoint;
      readonly arc?: {
        readonly centre: ExactPoint;
        readonly clockwise: boolean;
        readonly exact: boolean;
        readonly fullRadiusSquared?: ExactCoordinate;
      };
    }
) & { readonly offset?: ExactPoint };

function placementKey(placement: CopperPlacement) {
  const { offset } = placement;
  const position = (point: ExactPoint) =>
    exactPointKey(
      offset ? { x: addExact(point.x, offset.x), y: addExact(point.y, offset.y) } : point,
    );
  if (placement.kind === 'flash') return ['flash', position(placement.origin)];
  const { arc } = placement;
  if (arc?.fullRadiusSquared)
    return ['circle', position(arc.centre), exactCoordinateKey(arc.fullRadiusSquared)];
  const start = position(placement.start);
  const end = position(placement.end);
  // An exact centreline sweeps the same fixed aperture in reverse. For rounded arcs
  // preserve traversal, as endpoint-preserving reconstruction can depend on it.
  const reverse = (!arc || arc.exact) && start > end;
  const endpoints = reverse ? [end, start] : [start, end];
  return arc
    ? ['arc', ...endpoints, position(arc.centre), arc.clockwise !== reverse]
    : ['line', ...endpoints];
}

export function redundantCopperObjects(
  exposures: readonly Exposure[],
  records: readonly ObjectMetadata[],
  placements: WeakMap<Shape, CopperPlacement>,
  limit: number,
): GerberDiagnostic[] {
  const diagnostics: GerberDiagnostic[] = [];
  const seen = new Set<string>();
  const reported = new Set<number>();
  const keys = new Map<string, number>();
  const attributeKeys = new WeakMap<Attributes, number>();
  const fieldKeys = new WeakMap<readonly string[], number>();
  const intern = (value: string) => {
    const existing = keys.get(value);
    if (existing !== undefined) return existing;
    const key = keys.size;
    keys.set(value, key);
    return key;
  };
  const attributeKey = (attributes: Attributes) => {
    let key = attributeKeys.get(attributes);
    if (key === undefined) {
      // Repeated snapshots share field arrays. Keep large fields out of individual object keys.
      const entries = Object.entries(attributes).map(([name, fields]) => {
        let fieldKey = fieldKeys.get(fields);
        if (fieldKey === undefined) {
          fieldKey = intern(JSON.stringify(fields));
          fieldKeys.set(fields, fieldKey);
        }
        return [intern(name), fieldKey] as const;
      });
      entries.sort(([left], [right]) => left - right);
      key = intern(JSON.stringify(entries));
      attributeKeys.set(attributes, key);
    }
    return key;
  };
  let polarity: Exposure['polarity'] | undefined;
  for (let index = 0; index < exposures.length && diagnostics.length < limit; index++) {
    const exposure = exposures[index];
    const metadata = records[index];
    if (!exposure || !metadata) continue;
    const { aperture, definition, transform, span, apertureAttributes, objectAttributes } =
      metadata;
    const placement = placements.get(exposure.shape);
    // A change of polarity may remove or restore material. Only compare repeated exposures
    // within a run whose operations commute.
    if (polarity !== exposure.polarity) {
      seen.clear();
      polarity = exposure.polarity;
    }
    const block = metadata.blockFlashOrigin;
    if (block) {
      // A block flash is one command, including when it expands to several exposures.
      // Mixed-polarity blocks interrupt a run and cannot commute with an intervening object.
      let mixed = false;
      while (index + 1 < exposures.length) {
        const next = records[index + 1];
        const origin = next?.blockFlashOrigin;
        if (next?.span !== span || origin?.x !== block.x || origin.y !== block.y) break;
        const nextShape = exposures[index + 1]?.shape;
        const nextPlacement = nextShape && placements.get(nextShape);
        if (
          (nextPlacement === undefined) !== (placement === undefined) ||
          nextPlacement?.offset !== placement?.offset
        )
          break;
        index++;
        if (exposures[index]?.polarity !== polarity) mixed = true;
      }
      if (mixed) {
        seen.clear();
        continue;
      }
    }
    if (!placement) continue;
    // An aperture number can be reassigned by a historical file. Definition spans identify the
    // tool in force when this object was plotted, even when later commands reuse that number.
    const key = JSON.stringify([
      aperture,
      definition?.span?.startOffset,
      transform,
      attributeKey(apertureAttributes),
      attributeKey(objectAttributes),
      placementKey(placement),
    ]);
    if (!seen.has(key)) seen.add(key);
    else if (!reported.has(span.startOffset)) {
      reported.add(span.startOffset);
      const flash = placement.kind === 'flash';
      diagnostics.push({
        severity: 'warning',
        code: flash ? 'REDUNDANT_FLASH' : 'REDUNDANT_DRAW',
        message: flash ? 'Repeated identical copper flash.' : 'Repeated identical copper draw.',
        span,
      });
    }
  }
  return diagnostics;
}
