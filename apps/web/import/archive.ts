import type { ImportFile } from './board';
import { importLimits } from './board';
import { abortError } from './worker';
import { extractZip, type ZipEntry, zipLimits } from './zip';
/** Both picker and drop expand into the same ordered file queue; archive paths never become filesystem paths. */
export async function expandArchives(
  files: readonly ImportFile[],
  options: {
    signal?: AbortSignal;
    extract?: (bytes: Uint8Array) => Promise<readonly ZipEntry[]>;
  } = {},
): Promise<readonly ImportFile[]> {
  if (files.length > importLimits.files)
    throw new Error(`At most ${importLimits.files} input files are processed per batch.`);
  const expanded: ImportFile[] = [];
  let inputBytes = 0,
    expandedBytes = 0;
  for (const file of files) {
    if (options.signal?.aborted) throw abortError();
    inputBytes += file.size;
    try {
      if (inputBytes > importLimits.totalBytes)
        throw new Error(`Batch input exceeds ${importLimits.totalBytes} bytes.`);
      if (!/\.zip$/i.test(file.name)) {
        expandedBytes += file.size;
        if (expandedBytes > importLimits.totalBytes)
          throw new Error(`Expanded batch exceeds ${importLimits.totalBytes} bytes.`);
        expanded.push(file);
        continue;
      }
      if (file.size > zipLimits.compressed || !file.arrayBuffer)
        throw new Error('Archive is oversized or unreadable.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (options.signal?.aborted) throw abortError();
      if (bytes.length !== file.size) throw new Error('Archive file size mismatch.');
      const entries = options.extract ? await options.extract(bytes) : extractZip(bytes);
      if (options.signal?.aborted) throw abortError();
      if (!entries.length) throw new Error('Archive contains no files.');
      // Reserve the entire archive expansion before appending members; a failed archive contributes only its error row.
      const size = entries.reduce((sum, entry) => sum + entry.bytes.length, 0);
      if (expandedBytes + size > importLimits.totalBytes)
        throw new Error(`Expanded batch exceeds ${importLimits.totalBytes} bytes.`);
      expandedBytes += size;
      for (const entry of entries)
        expanded.push({
          name: entry.name.split('/').at(-1) ?? entry.name,
          // Archive provenance is display-only; duplicate basenames remain independent ordered files.
          archivePath: `${file.name} / ${entry.name}`,
          size: entry.bytes.length,
          text: async () => new TextDecoder('utf-8', { fatal: true }).decode(entry.bytes),
        });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      expanded.push({
        name: file.name,
        size: 0,
        text: async () => '',
        failure: error instanceof Error ? error.message : 'Unable to extract archive.',
      });
    }
  }
  return expanded;
}
