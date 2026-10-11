import type { ZipResponse } from '../import/archive-worker';
import { extractZip } from '../import/zip';

self.onmessage = (event: MessageEvent<Uint8Array>) => {
  const send = (response: ZipResponse) => self.postMessage(response);
  try {
    const entries = extractZip(event.data, (name, index, total) =>
      send({ kind: 'progress', message: `${index + 1}/${total} · Extracting ${name}` }),
    );
    send({ kind: 'result', entries });
  } catch (error) {
    send({ kind: 'error', message: error instanceof Error ? error.message : 'Archive failed.' });
  }
};
