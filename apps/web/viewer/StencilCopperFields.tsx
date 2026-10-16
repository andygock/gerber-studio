import { type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { useMemo, useState } from 'react';
import type { StencilModification } from '../artwork/stencil-modifications';

// Pairing never registers/repositions layers. Both layers already share the board's physical mm frame.
export function StencilCopperFields({
  layers,
  targets,
  pairs,
  onChange,
}: {
  layers: readonly BoardLayer<GeometryDocument>[];
  targets: readonly string[];
  pairs: NonNullable<StencilModification['copper']>;
  onChange: (pairs: NonNullable<StencilModification['copper']>, owner?: GeometryDocument) => void;
}) {
  const [layerId, setLayerId] = useState(''),
    [itemId, setItemId] = useState(''),
    [target, setTarget] = useState(''),
    [reviewed, setReviewed] = useState(false);
  const layer = layers.find((l) => l.id === layerId),
    items = useMemo(
      () => (layer?.geometry ? selectionItems(layer.geometry) : []),
      [layer?.geometry],
    );
  return (
    <details>
      <summary>Copper reference pairing</summary>
      <label>
        Paste target
        <select
          aria-label="Copper pairing target"
          value={target}
          onChange={(e) => {
            setTarget(e.target.value);
            setReviewed(false);
          }}
        >
          <option value="">Choose target</option>
          {targets.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label>
        Copper layer
        <select
          aria-label="Copper reference layer"
          value={layerId}
          onChange={(e) => {
            setLayerId(e.target.value);
            setItemId('');
            setReviewed(false);
          }}
        >
          <option value="">Choose aligned layer</option>
          {layers
            .filter((l) => l.geometry)
            .map((l) => (
              <option key={l.id} value={l.id}>
                {l.displayName} · {l.classification ?? 'unclassified'}
              </option>
            ))}
        </select>
      </label>
      <label>
        Copper opening
        <select
          aria-label="Copper reference item"
          value={itemId}
          onChange={(e) => {
            setItemId(e.target.value);
            setReviewed(false);
          }}
        >
          <option value="">Choose item</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.id} · {i.geometry.areaMm2.toFixed(4)} mm² · {i.centre.x.toFixed(3)},
              {i.centre.y.toFixed(3)}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
        Copper alignment and target pairing reviewed
      </label>
      <button
        type="button"
        disabled={!reviewed || !target || !itemId || !layer?.geometry}
        onClick={() => {
          const item = items.find((i) => i.id === itemId);
          if (!item || !layer?.geometry || !targets.includes(target)) return;
          onChange(
            [
              ...pairs.filter((p) => p.target !== target),
              {
                target,
                layerId: layer.id,
                layerName: layer.displayName,
                itemId,
                alignmentReviewed: true,
                geometry: item.geometry,
              },
            ],
            layer.geometry,
          );
        }}
      >
        Assign copper reference
      </button>
      {pairs.map((p) => (
        <p key={p.target}>
          Target {p.target}: {p.layerName} / {p.itemId}, {p.geometry.areaMm2.toFixed(4)} mm²{' '}
          <button
            type="button"
            onClick={() => onChange(pairs.filter((other) => other.target !== p.target))}
          >
            Remove copper reference {p.target}
          </button>
        </p>
      ))}
      {!pairs.length && (
        <p>
          Copper coverage unavailable until an explicit reference is assigned. No automatic
          registration or copper-area inference.
        </p>
      )}
    </details>
  );
}
