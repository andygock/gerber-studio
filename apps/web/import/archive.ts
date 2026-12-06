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
    throw new Error(`Selected ${files.length} input files (batch limit ${importLimits.files}).`);
  const expanded: ImportFile[] = [];
  let inputBytes = 0,
    expandedBytes = 0;
  for (const file of files) {
    if (options.signal?.aborted) throw abortError();
    inputBytes += file.size;
    try {
      if (inputBytes > importLimits.totalBytes)
        throw new Error(
          `Batch input through this file is ${inputBytes} bytes (limit ${importLimits.totalBytes} bytes).`,
        );
      if (/\.(?:rar|7z|tar|tgz|gz|bz2|xz|zst|cab)$/i.test(file.name))
        throw new Error(
          'Fabrication archives must use ZIP. Select the individual files or a ZIP archive.',
        );
      if (!/\.zip$/i.test(file.name)) {
        expandedBytes += file.size;
        if (expandedBytes > importLimits.totalBytes)
          throw new Error(
            `Expanded batch would total ${expandedBytes} bytes (limit ${importLimits.totalBytes} bytes).`,
          );
        expanded.push(file);
        continue;
      }
      if (file.size > zipLimits.compressed)
        throw new Error(
          `Archive size is ${file.size} bytes (compressed size limit ${zipLimits.compressed} bytes).`,
        );
      if (!file.arrayBuffer) throw new Error('Archive is unreadable.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (options.signal?.aborted) throw abortError();
      if (bytes.length !== file.size) throw new Error('Archive file size mismatch.');
      const entries = options.extract ? await options.extract(bytes) : extractZip(bytes);
      if (options.signal?.aborted) throw abortError();
      if (!entries.length) throw new Error('Archive contains no files.');
      // Reserve the entire archive expansion before appending members; a failed archive contributes only its error row.
      const size = entries.reduce((sum, entry) => sum + entry.bytes.length, 0);
      if (expandedBytes + size > importLimits.totalBytes)
        throw new Error(
          `Expanded batch would total ${expandedBytes + size} bytes (limit ${importLimits.totalBytes} bytes).`,
        );
      expandedBytes += size;
      for (const entry of entries)
        expanded.push({
          name: entry.name.split('/').at(-1) ?? entry.name,
          // Archive provenance is display-only; duplicate basenames remain independent ordered files.
          archivePath: `${file.name} / ${entry.name}`,
          size: entry.bytes.length,
          text: async () => new TextDecoder('utf-8', { fatal: true }).decode(entry.bytes),
          arrayBuffer: async () => Uint8Array.from(entry.bytes).buffer,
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
