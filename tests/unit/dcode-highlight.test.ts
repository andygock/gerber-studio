import type { GeometryDocument } from '@gerber-studio/geometry';
import { expect, test, vi } from 'vitest';
import { dcodeHighlightColour, drawDcodeHighlights } from '../../apps/web/viewer/dcode-highlight';

test('D-code accent avoids current visible artwork colours and reacts to palette changes', () => {
  expect(dcodeHighlightColour(['#00ffff'])).not.toBe('#00ffff');
  const first = dcodeHighlightColour(['#8ab6ed']);
  expect(dcodeHighlightColour(['#8ab6ed', first])).not.toBe(first);
  expect(dcodeHighlightColour(['#FFFF00', '#ff00ff', '#00ffff'])).not.toBe('#ffff00');
});

test('D-code outlines retain an opaque casing and three CSS pixel accent across zoom levels', () => {
  // Record real renderer strokes rather than mocking away the drawing contract.
  const strokes: { colour: string; width: number }[] = [];
  const context = {
    beginPath() {},
    closePath() {},
    setLineDash: vi.fn(),
    strokeStyle: '',
    lineWidth: 0,
    stroke(this: CanvasRenderingContext2D) {
      strokes.push({ colour: String(this.strokeStyle), width: this.lineWidth });
    },
  } as unknown as CanvasRenderingContext2D;
  const geometry = { contours: [] } as unknown as GeometryDocument;
  for (const scale of [2, 100]) {
    strokes.length = 0;
    drawDcodeHighlights(context, [geometry, geometry], scale, '#ffff00');
    expect(strokes).toEqual([
      { colour: '#101518', width: 7 / scale },
      { colour: '#101518', width: 7 / scale },
      { colour: '#ffff00', width: 3 / scale },
      { colour: '#ffff00', width: 3 / scale },
    ]);
    expect(context.setLineDash).toHaveBeenCalledWith([]);
  }
});
