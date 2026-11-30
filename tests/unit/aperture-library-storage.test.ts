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

it('migrates v1 stores in place and refuses older writers after the proportional-template upgrade', async () => {
  const empty = await import('../../apps/web/library/model').then((m) => m.emptyLibrary());
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('gerber-studio-aperture-library', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('metadata');
      r.result.createObjectStore('entries', { keyPath: 'id' });
      r.result.createObjectStore('rules', { keyPath: 'id' });
    };
    r.onerror = () => reject(r.error);
    r.onsuccess = () => resolve(r.result);
  });
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction('metadata', 'readwrite');
    const { entries: _entries, rules: _rules, ...metadata } = empty;
    t.objectStore('metadata').put({ ...metadata, extensions: { v1: 'retained' } }, 'library');
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error);
  });
  db.close();
  expect((await loadLibrary()).extensions).toEqual({ v1: 'retained' });
  for (const version of [1, 2]) {
    await expect(
      new Promise((resolve, reject) => {
        const r = indexedDB.open('gerber-studio-aperture-library', version);
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          r.result.close();
          resolve(true);
        };
      }),
    ).rejects.toMatchObject({ name: 'VersionError' });
  }
});

it('refuses a blocked upgrade and recovers after the old connection closes', async () => {
  // A live v1 client may hold a write transaction; never clear its stores to force an upgrade.
  const old = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('gerber-studio-aperture-library', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('metadata');
      r.result.createObjectStore('entries', { keyPath: 'id' });
      r.result.createObjectStore('rules', { keyPath: 'id' });
    };
    r.onerror = () => reject(r.error);
    r.onsuccess = () => resolve(r.result);
  });
  await expect(loadLibrary()).rejects.toThrow('upgrade blocked');
  old.close();
  expect((await loadLibrary()).entries).toEqual([]);
});
