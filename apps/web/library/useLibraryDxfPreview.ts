import type { GeometryDocument } from '@gerber-studio/geometry';
import { useEffect, useMemo, useState } from 'react';
import type { DxfImportSettings, DxfPattern } from '../artwork/dxf';
import type { DxfInputUnits } from '../artwork/dxf/units';
import { replacementInWorker } from '../artwork/replacement-worker';

// Material review uses the existing strict admission Worker, not linework that could hide invalid holes.
// Every immutable control snapshot owns its result; changing units/layers immediately hides stale material.
export function useLibraryDxfPreview(
  pattern: DxfPattern | null,
  units: DxfInputUnits | '',
  layers: readonly string[],
  settings: DxfImportSettings,
) {
  const owner = useMemo(
    () => ({ pattern, units, layers, settings }),
    [pattern, units, layers, settings],
  );
  const [result, setResult] = useState<{
    owner: typeof owner;
    geometry: GeometryDocument | null;
    error: string | null;
  } | null>(null);
  const ready = !!pattern && !!units && !!layers.length && !!settings.types.length;
  useEffect(() => {
    if (!pattern || !units || !layers.length || !settings.types.length) return;
    const controller = new AbortController();
    void replacementInWorker(
      { kind: 'import', pattern, units, layers, dxfSettings: settings },
      controller.signal,
    )
      .then((geometry) => {
        if (!controller.signal.aborted) setResult({ owner, geometry, error: null });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResult({
            owner,
            geometry: null,
            error: error instanceof Error ? error.message : String(error),
          });
      });
    return () => controller.abort();
  }, [pattern, units, layers, settings, owner]);
  const current = result?.owner === owner ? result : null;
  return {
    geometry: current?.geometry ?? null,
    error: current?.error ?? null,
    busy: ready && !current,
  };
}
