import { afterEach, expect, it, vi } from 'vitest';
import { recordFirstDraw, recordReceipt } from '../../apps/web/import/timing';
import type { WorkerResponse } from '../../apps/web/workers/protocol';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('samples rapid stage transitions but delivers the result immediately', async () => {
  const messages: WorkerResponse[] = [];
  const scope = {
    postMessage: (m: WorkerResponse) => messages.push(m),
    onmessage: (_: { data: { source: string } }) => {},
  };
  vi.stubGlobal('self', scope);
  await import('../../apps/web/workers/gerber');
  vi.spyOn(performance, 'now').mockReturnValue(10);
  scope.onmessage({ data: { source: '%FSLAX36Y36*%%MOMM*%%ADD10R,1X1*%D10*X0Y0D03*M02*' } });
  expect(messages.map((m) => m.kind)).toEqual(['ready', 'progress', 'result']);
});

it('measures delivery and the first draw once per geometry', () => {
  const measure = vi.fn();
  vi.stubGlobal('performance', {
    timeOrigin: 1000,
    now: vi.fn().mockReturnValueOnce(50).mockReturnValueOnce(80),
    measure,
  });
  const geometry = {};
  recordReceipt(geometry, 1040, 30);
  recordFirstDraw({}, 'other');
  recordFirstDraw(geometry, 'copper');
  recordFirstDraw(geometry, 'copper');
  expect(measure.mock.calls.map(([, m]) => [m.start, m.end, m.detail.layer])).toEqual([
    [10, 40, 'copper'],
    [40, 50, 'copper'],
    [50, 80, 'copper'],
  ]);
});
