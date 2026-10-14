import { expect, it, vi } from 'vitest';
import { drawSnapMarker } from '../../apps/web/viewer/snap-marker';

// Screen-space evidence checks the meaningful marker differences, not every drawing instruction.
it('distinguishes endpoint squares, midpoint triangles and centre circles at fixed pixel sizes', () => {
  const rect = vi.fn(),
    arc = vi.fn(),
    lineTo = vi.fn();
  const context = {
    beginPath: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo,
    rect,
    arc,
    setLineDash: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  drawSnapMarker(context, { x: 100, y: 200 }, 'endpoint');
  expect(rect).toHaveBeenCalledWith(95, 195, 10, 10);
  drawSnapMarker(context, { x: 100, y: 200 }, 'midpoint');
  expect(lineTo).toHaveBeenCalledTimes(3);
  expect(arc).not.toHaveBeenCalled();
  drawSnapMarker(context, { x: 100, y: 200 }, 'center');
  expect(arc).toHaveBeenCalledWith(100, 200, 5, 0, 2 * Math.PI);
});
