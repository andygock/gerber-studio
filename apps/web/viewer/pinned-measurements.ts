import type { ClearanceResult } from './clearance';
import type { MeasurementKind } from './MeasurementPanel';
import { distanceSummary, type SnapTarget } from './measurements';

// Targets retain their immutable pick owners so the viewer can discard pins invalidated by layer edits.
export interface PinnedMeasurement {
  readonly id: number;
  readonly label: string;
  readonly kind: MeasurementKind;
  readonly targets: readonly SnapTarget[];
  readonly clearance: ClearanceResult | null;
}
export function pinnedSummary(pin: PinnedMeasurement): string {
  const a = pin.targets[0],
    b = pin.targets[1];
  if (!a || !b) return 'Incomplete measurement';
  if (pin.clearance)
    return `${pin.clearance.distance.toFixed(6)} mm · ${pin.clearance.relation === 'gap' ? 'edge clearance' : pin.clearance.relation === 'overlap' ? 'overlapping' : 'contact / overlap'} · ± ${pin.clearance.uncertaintyMm.toFixed(6)} mm`;
  const result = distanceSummary(a.point, b.point);
  return `${result.distance.toFixed(6)} mm · ΔX ${result.dx.toFixed(6)} · ΔY ${result.dy.toFixed(6)} · ${result.distance ? `${result.angle.toFixed(3)}°` : 'angle undefined'}`;
}
// For clearance, copy actual nearest-boundary witnesses rather than the centroids used to choose items.
export function pinnedText(pins: readonly PinnedMeasurement[]): string {
  return pins
    .map((pin) => {
      const a = pin.clearance?.a ?? pin.targets[0]?.point,
        b = pin.clearance?.b ?? pin.targets[1]?.point;
      return `${pin.label}: ${pinnedSummary(pin)}\nA: ${a?.x.toFixed(6)}, ${a?.y.toFixed(6)} mm\nB: ${b?.x.toFixed(6)}, ${b?.y.toFixed(6)} mm`;
    })
    .join('\n\n');
}
