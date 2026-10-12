import type { ZipResponse } from '../import/archive-worker';
import { extractZip } from '../import/zip';

// Progress counts members before/after CRC-validated extraction, including directory records.
self.onmessage = (event: MessageEvent<Uint8Array>) => {
  const send = (response: ZipResponse) => self.postMessage(response);
  try {
    const entries = extractZip(event.data, (name, index, total) =>
      send({
        kind: 'progress',
        message: `Extracting archive entries: ${index}/${total} · ${name}`,
        progress: { stage: 'Extracting archive entries', completed: index, total },
      }),
    );
    send({ kind: 'result', entries });
  } catch (error) {
    send({ kind: 'error', message: error instanceof Error ? error.message : 'Archive failed.' });
  }
};
