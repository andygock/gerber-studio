import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Scan first-party runtime sources, not documentation or dependencies. OPFS remains a separate,
// explicitly justified design choice; these entry points expose the user's external filesystem.
export function checkBrowserApis(root: string): string[] {
  const failures: string[] = [];
  const forbidden =
    /\b(showOpenFilePicker|showSaveFilePicker|showDirectoryPicker|chooseFileSystemEntries|getAsFileSystemHandle|webkitRequestFileSystem|requestFileSystem)\b/;
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (['node_modules', '.next', 'dist', '.git'].includes(entry.name)) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (/\.[cm]?[jt]sx?$/.test(entry.name) && forbidden.test(readFileSync(path, 'utf8')))
        failures.push(path);
    }
  };
  for (const directory of ['apps', 'packages']) visit(join(root, directory));
  return failures;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const failures = checkBrowserApis(process.cwd());
  if (failures.length)
    throw new Error(`Unsupported external filesystem APIs: ${failures.join(', ')}`);
  console.log(
    'PASS: no external File System Access API entry points in application/workspace sources.',
  );
}
