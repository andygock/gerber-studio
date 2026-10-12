import type { GeometryDocument } from '@gerber-studio/geometry';
import { measureClearance } from '../viewer/clearance';

// The adapter creates a Worker per query and cancels by termination; this endpoint stays synchronous/pure.
self.onmessage = (event: MessageEvent<{ a: GeometryDocument; b: GeometryDocument }>) => {
  try {
    self.postMessage({ result: measureClearance(event.data.a, event.data.b) });
  } catch (cause) {
    self.postMessage({ error: cause instanceof Error ? cause.message : 'Clearance failed.' });
  }
};
