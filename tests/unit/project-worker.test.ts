import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectInWorker } from '../../apps/web/project/worker';

// This transport fake intentionally does no compression. It verifies ownership at the asynchronous
// boundary, independently of the codec round trips and UI publication tests.
class Transport {
  static latest: Transport;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = false;
  constructor() {
    Transport.latest = this;
  }
  postMessage() {}
  terminate() {
    this.terminated = true;
  }
}
afterEach(() => vi.unstubAllGlobals());
describe('project Worker lifetime', () => {
  const start = (signal = new AbortController().signal) =>
    projectInWorker({ kind: 'open', bytes: new Uint8Array() }, signal);
  it('terminates cancellation and ignores captured late results', async () => {
    vi.stubGlobal('Worker', Transport);
    const abort = new AbortController();
    const promise = start(abort.signal);
    const late = Transport.latest.onmessage;
    abort.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(Transport.latest.terminated).toBe(true);
    expect(Transport.latest.onmessage).toBeNull();
    late?.({ data: { kind: 'opened', snapshot: {} } });
  });
  it('does not construct a Worker for an already cancelled request', async () => {
    const workerConstructor = vi.fn();
    vi.stubGlobal('Worker', workerConstructor);
    const abort = new AbortController();
    abort.abort();
    await expect(start(abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(workerConstructor).not.toHaveBeenCalled();
  });
  for (const kind of ['error', 'messageerror', 'wrong-result', 'codec-error'] as const) {
    it(`releases the Worker after ${kind}`, async () => {
      vi.stubGlobal('Worker', Transport);
      const promise = start();
      if (kind === 'error') Transport.latest.onerror?.({ message: 'Failed' });
      if (kind === 'messageerror') Transport.latest.onmessageerror?.();
      if (kind === 'wrong-result')
        Transport.latest.onmessage?.({ data: { kind: 'saved', bytes: [] } });
      if (kind === 'codec-error')
        Transport.latest.onmessage?.({ data: { kind: 'error', message: 'Invalid project' } });
      await expect(promise).rejects.toThrow();
      expect(Transport.latest.terminated).toBe(true);
    });
  }
  it('cleans up a failed structured clone', async () => {
    class Throwing extends Transport {
      override postMessage() {
        throw new Error('Cannot clone');
      }
    }
    vi.stubGlobal('Worker', Throwing);
    await expect(start()).rejects.toThrow('Cannot clone');
    expect(Transport.latest.terminated).toBe(true);
  });
  it('publishes one result and releases the Worker', async () => {
    vi.stubGlobal('Worker', Transport);
    const promise = start();
    const result = { kind: 'opened', snapshot: {} };
    Transport.latest.onmessage?.({ data: result });
    await expect(promise).resolves.toEqual(result);
    expect(Transport.latest.terminated).toBe(true);
  });
});
