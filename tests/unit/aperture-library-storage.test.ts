// @vitest-environment jsdom
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadLibrary, saveLibrary } from '../../apps/web/library/repository';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});
describe('transactional browser library', () => {
  it('cancels before publication without changing the saved generation', async () => {
    const empty = await loadLibrary(),
      saved = await saveLibrary(empty, empty),
      controller = new AbortController();
    const pending = saveLibrary(
      saved,
      { ...saved, extensions: { marker: 'cancelled' } },
      controller.signal,
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect((await loadLibrary()).generation).toBe(saved.generation);
    expect((await loadLibrary()).extensions).toEqual({});
  });
  it('rolls back a synchronous storage failure and retains the last successful generation', async () => {
    const empty = await loadLibrary(),
      saved = await saveLibrary(empty, { ...empty, extensions: { marker: 'durable' } });
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    });
    await expect(saveLibrary(saved, { ...saved, extensions: { marker: 'lost' } })).rejects.toThrow(
      'Storage quota exceeded',
    );
    put.mockRestore();
    expect((await loadLibrary()).extensions).toEqual({ marker: 'durable' });
    expect((await loadLibrary()).generation).toBe(saved.generation);
  });
  it('persists a revision and rejects stale tabs atomically', async () => {
    const empty = await loadLibrary();
    const saved = await saveLibrary(empty, { ...empty, extensions: { marker: 'first' } });
    expect((await loadLibrary()).extensions).toEqual({ marker: 'first' });
    await expect(saveLibrary(empty, { ...empty, extensions: { marker: 'stale' } })).rejects.toThrow(
      'another tab',
    );
    expect((await loadLibrary()).generation).toBe(saved.generation);
    expect((await loadLibrary()).extensions).toEqual({ marker: 'first' });
  });
  it('refuses invalid state before publishing anything', async () => {
    const empty = await loadLibrary();
    await expect(
      saveLibrary(empty, { ...empty, rules: [{ id: 'broken' } as never] }),
    ).rejects.toThrow();
    expect((await loadLibrary()).generation).toBe(0);
  });
});
