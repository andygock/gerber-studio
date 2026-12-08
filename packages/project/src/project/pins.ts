import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardDocument, PointMm } from '@gerber-studio/shared';
import type { ClearanceResult } from '../geometry/clearance.js';
import type { InspectPick } from '../geometry/inspection.js';
import { inspectionLayers } from '../geometry/inspection.js';
import type { Camera } from './camera.js';

export type MeasurementKind = 'point' | 'centre' | 'clearance';

interface PinnedMeasurement {
  readonly id: number;
  readonly label: string;
  readonly kind: MeasurementKind;
  readonly targets: readonly { point: PointMm; label: string; pick: InspectPick | null }[];
  readonly clearance: ClearanceResult | null;
}

// Pick keys reference the saved layer/item identity, never an entire cyclic runtime pick/board graph.
export interface ProjectPin {
  id: number;
  label: string;
  kind: MeasurementKind;
  targets: readonly { point: PointMm; label: string; pickKey: string | null }[];
  clearance: ClearanceResult | null;
}
export interface ProjectView {
  camera: Camera;
  pins: readonly ProjectPin[];
}

export function serialisePins(pins: readonly PinnedMeasurement[]): readonly ProjectPin[] {
  return pins.map((pin) => ({
    ...pin,
    targets: pin.targets.map((target) => {
      const { pick, ...data } = target;
      return { ...data, pickKey: pick?.key ?? null };
    }),
  }));
}
// Rebuild pin ownership using the reopened immutable layer geometries so subsequent edits invalidate
// measurements just as they do in a newly imported session. Missing owners must never become free points.
export function restorePins(
  view: ProjectView,
  board: BoardDocument<GeometryDocument>,
): readonly PinnedMeasurement[] {
  if (!view.pins.length) return [];
  const picks = new Map(
    inspectionLayers(board)
      .flatMap((layer) => [...layer.artwork, ...layer.sources])
      .map((pick) => [pick.key, pick]),
  );
  const findPick = (key: string) => {
    const pick = picks.get(key);
    if (!pick) throw new Error('Saved measurement owner is unavailable.');
    return pick;
  };
  return view.pins.map((pin) => ({
    ...pin,
    targets: pin.targets.map((target) => ({
      ...target,
      pick: target.pickKey === null ? null : findPick(target.pickKey),
    })),
  }));
}
