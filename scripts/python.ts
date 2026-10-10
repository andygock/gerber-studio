import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export function pythonExecutable(root: string): string {
  const local = resolve(
    root,
    process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python',
  );
  return existsSync(local) ? local : process.platform === 'win32' ? 'python' : 'python3';
}
