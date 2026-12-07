import type { ImportFile } from './board';
import { artworkBatchByteLimit, importLimits } from './config';
import { abortError } from './worker';
import { extractZip, type ZipEntry, zipLimits } from './zip';

function isArtworkExportReport(entry: ZipEntry, names: ReadonlySet<string>): boolean {
  if (entry.name !== 'report.json') return false;
  try {
    const report = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(entry.bytes));
    const format = report?.options?.format;
    const arrangement = report?.options?.arrangement;
    if (
      report?.version !== 1 ||
      report.worldUnits !== 'mm' ||
      !['gbr', 'svg', 'dxf', 'pdf'].includes(format) ||
      !['grouped', 'individual'].includes(arrangement) ||
      !Array.isArray(report.files)
    )
      return false;
    const output = new Set<string>();
    for (const file of report.files) {
      if (typeof file?.name !== 'string' || typeof file.source !== 'string') return false;
      if (file.output === null) continue;
      if (
        typeof file.output !== 'string' ||
        !(arrangement === 'grouped'
          ? file.output === `board.${format}`
          : /^\d{2}-[a-z0-9_-]+\.[a-z]+$/i.test(file.output) && file.output.endsWith(`.${format}`))
      )
        return false;
      output.add(file.output);
    }
    return output.size > 0 && [...output].every((name) => names.has(name));
  } catch {
    return false;
  }
}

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
  const batchByteLimit = artworkBatchByteLimit(files);
  const expanded: ImportFile[] = [];
  let inputBytes = 0,
    expandedBytes = 0;
  for (const file of files) {
    if (options.signal?.aborted) throw abortError();
    inputBytes += file.size;
    try {
      if (inputBytes > batchByteLimit)
        throw new Error(
          `Batch input through this file is ${inputBytes} bytes (limit ${batchByteLimit} bytes).`,
        );
      if (/\.(?:rar|7z|tar|tgz|gz|bz2|xz|zst|cab)$/i.test(file.name))
        throw new Error(
          'Fabrication archives must use ZIP. Select the individual files or a ZIP archive.',
        );
      if (!/\.zip$/i.test(file.name)) {
        expandedBytes += file.size;
        if (expandedBytes > batchByteLimit)
          throw new Error(
            `Expanded batch would total ${expandedBytes} bytes (limit ${batchByteLimit} bytes).`,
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
      if (expandedBytes + size > batchByteLimit)
        throw new Error(
          `Expanded batch would total ${expandedBytes + size} bytes (limit ${batchByteLimit} bytes).`,
        );
      expandedBytes += size;
      const names = new Set(entries.map(({ name }) => name));
      for (const entry of entries) {
        if (isArtworkExportReport(entry, names)) continue;
        expanded.push({
          name: entry.name.split('/').at(-1) ?? entry.name,
          // Archive provenance is display-only; duplicate basenames remain independent ordered files.
          archivePath: `${file.name} / ${entry.name}`,
          size: entry.bytes.length,
          text: async () => new TextDecoder('utf-8', { fatal: true }).decode(entry.bytes),
          arrayBuffer: async () => Uint8Array.from(entry.bytes).buffer,
        });
      }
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
