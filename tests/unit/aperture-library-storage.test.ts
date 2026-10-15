// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadLibrary, saveLibrary } from '../../apps/web/library/repository';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});
describe('transactional browser library', () => {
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
