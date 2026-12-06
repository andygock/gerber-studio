// Geometry identity survives board publication. Weak keys let cancelled or hidden
// imports disappear without storing transient performance data in project files.
const receipts = new WeakMap<
  object,
  { finished: number; received: number; processingMs: number }
>();

export function recordReceipt(geometry: object, finishedAt: number, processingMs: number) {
  const received = performance.now();
  // Workers have their own time origin. Clock precision can vary across contexts.
  const finished = Math.max(0, Math.min(received, finishedAt - performance.timeOrigin));
  if (!Number.isFinite(finished)) return undefined;
  receipts.set(geometry, { finished, received, processingMs });
  return finished;
}

export function recordFirstDraw(geometry: object, name: string) {
  const timing = receipts.get(geometry);
  if (!timing) return;
  receipts.delete(geometry);
  const { finished, received, processingMs } = timing;
  const drawn = performance.now();
  const detail = { layer: name };
  performance.measure('Gerber processing', {
    start: Math.max(0, finished - processingMs),
    end: finished,
    detail,
  });
  performance.measure('Gerber result delivery', { start: finished, end: received, detail });
  performance.measure('Gerber receipt to first canvas draw', {
    start: received,
    end: drawn,
    detail,
  });
}
