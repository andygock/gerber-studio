import { type ApertureLibrary, emptyLibrary, validateLibrary } from './model';

const databaseName = 'gerber-studio-aperture-library';
const changedEvent = 'gerber-studio-library-change';
type Metadata = Omit<ApertureLibrary, 'entries' | 'rules'>;
// Each operation owns its connection. Closing on versionchange prevents an idle tab blocking upgrades.
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const request = indexedDB.open(databaseName, 2);
    let blocked = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      // v2 adds parameterised records without rewriting v1 entries; older clients cannot reopen at v1.
      if (!db.objectStoreNames.contains('metadata')) db.createObjectStore('metadata');
      if (!db.objectStoreNames.contains('entries'))
        db.createObjectStore('entries', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('rules')) db.createObjectStore('rules', { keyPath: 'id' });
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Library upgrade blocked. Close other Gerber Studio tabs and retry.'));
    };
    request.onerror = () => reject(request.error ?? new Error('Cannot open local library.'));
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}
export async function loadLibrary(): Promise<ApertureLibrary> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['metadata', 'entries', 'rules'], 'readonly');
    const metadata = tx.objectStore('metadata').get('library'),
      entries = tx.objectStore('entries').getAll(),
      rules = tx.objectStore('rules').getAll();
    tx.oncomplete = () => {
      db.close();
      try {
        resolve(
          metadata.result
            ? validateLibrary({ ...metadata.result, entries: entries.result, rules: rules.result })
            : emptyLibrary(),
        );
      } catch (error) {
        reject(error);
      }
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error('Cannot read local library.'));
    };
  });
}
// Compare-and-swap occurs inside the same read/write transaction as publication, including first save.
// Only changed records are written: browsing or editing one note does not rewrite other geometry blobs.
export async function saveLibrary(
  expected: ApertureLibrary,
  next: ApertureLibrary,
  signal?: AbortSignal,
): Promise<ApertureLibrary> {
  if (signal?.aborted) throw new DOMException('Library save cancelled.', 'AbortError');
  const saved = validateLibrary({ ...next, id: expected.id, generation: expected.generation + 1 });
  const db = await openDatabase();
  if (signal?.aborted) {
    db.close();
    throw new DOMException('Library save cancelled.', 'AbortError');
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['metadata', 'entries', 'rules'], 'readwrite');
    let conflict = false;
    let writeFailure: string | null = null;
    let cancelled = false;
    const abort = () => {
      cancelled = true;
      tx.abort();
    };
    signal?.addEventListener('abort', abort, { once: true });
    const request = tx.objectStore('metadata').get('library');
    request.onsuccess = () => {
      const actual = request.result as Metadata | undefined;
      if (
        actual
          ? actual.id !== expected.id || actual.generation !== expected.generation
          : expected.generation !== 0
      ) {
        conflict = true;
        tx.abort();
        return;
      }
      try {
        const { entries, rules, ...metadata } = saved;
        for (const [name, before, after] of [
          ['entries', expected.entries, entries],
          ['rules', expected.rules, rules],
        ] as const) {
          const store = tx.objectStore(name),
            old = new Map(before.map((record) => [record.id, record]));
          for (const record of after) if (old.get(record.id) !== record) store.put(record);
          const ids = new Set(after.map((record) => record.id));
          for (const record of before) if (!ids.has(record.id)) store.delete(record.id);
        }
        tx.objectStore('metadata').put(metadata, 'library');
      } catch (error) {
        // Synchronous quota/clone failures in an IDB event handler must become a rejected save, not an
        // uncaught browser error. Explicit abort also rolls back any earlier writes in this transaction.
        writeFailure = error instanceof Error ? error.message : String(error);
        tx.abort();
      }
    };
    tx.onabort = () => {
      signal?.removeEventListener('abort', abort);
      db.close();
      if (cancelled) {
        reject(new DOMException('Library save cancelled before publication.', 'AbortError'));
        return;
      }
      reject(
        new Error(
          conflict
            ? 'Library changed in another tab. Reload the library before saving; your draft is retained.'
            : (writeFailure ??
                tx.error?.message ??
                'Library save failed. Check available browser storage.'),
        ),
      );
    };
    tx.oncomplete = () => {
      signal?.removeEventListener('abort', abort);
      db.close();
      window.dispatchEvent(new CustomEvent(changedEvent, { detail: saved.generation }));
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(changedEvent);
        channel.postMessage(saved.generation);
        channel.close();
      }
      resolve(saved);
    };
  });
}
export function subscribeLibrary(onChange: (generation: number) => void): () => void {
  const local = (event: Event) => onChange((event as CustomEvent<number>).detail);
  window.addEventListener(changedEvent, local);
  const channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(changedEvent);
  if (channel) channel.onmessage = (event) => onChange(event.data as number);
  return () => {
    window.removeEventListener(changedEvent, local);
    channel?.close();
  };
}
export async function libraryPersistence(request = false): Promise<string> {
  try {
    if (!navigator.storage?.persisted) return 'Persistence status unavailable';
    if ((await navigator.storage.persisted()) || (request && (await navigator.storage.persist())))
      return 'Persistent browser storage';
    return 'Best-effort browser storage';
  } catch {
    return 'Persistence status unavailable';
  }
}
