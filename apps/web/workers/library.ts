import { decodeLibrary, encodeLibrary } from '../library/codec';
import { findLibraryMatches } from '../library/matching';
import type { LibraryJob } from '../library/worker';

// Separate Worker entry avoids bundling a worker that recursively constructs itself through its adapter.
self.onmessage = async (event: MessageEvent<LibraryJob>) => {
  try {
    const job = event.data;
    const result =
      job.kind === 'encode'
        ? await encodeLibrary(job.library)
        : job.kind === 'decode'
          ? await decodeLibrary(job.bytes)
          : findLibraryMatches(job.source, job.target, job.toleranceMm);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
