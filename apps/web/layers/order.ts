import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';

export type Layer = BoardLayer<GeometryDocument>;
export type LayerDrop = { id: string; edge: 'before' | 'after' };

/** Display order is topmost first; the immutable board remains in paint order. */
export function reorderLayer(
  layers: readonly Layer[],
  id: string,
  target: LayerDrop,
): readonly Layer[] {
  if (
    id === target.id ||
    !layers.some((layer) => layer.id === id) ||
    !layers.some((layer) => layer.id === target.id)
  )
    return layers;
  const display = [...layers].reverse();
  const index = display.findIndex((layer) => layer.id === id);
  const [layer] = display.splice(index, 1);
  if (!layer) return layers;
  const destination =
    display.findIndex((item) => item.id === target.id) + (target.edge === 'after' ? 1 : 0);
  display.splice(destination, 0, layer);
  const result = display.reverse();
  return result.every((item, position) => item === layers[position]) ? layers : result;
}
