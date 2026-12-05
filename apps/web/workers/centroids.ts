import { type CentroidInput, parseCentroidInput } from '../pick-and-place/import';
import type { CentroidResponse } from '../pick-and-place/worker';

self.onmessage = async ({ data }: MessageEvent<CentroidInput>) => {
  const send = (response: CentroidResponse) => self.postMessage(response);
  try {
    send({ result: await parseCentroidInput(data) });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : String(error) });
  }
};
