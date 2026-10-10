import { spawnSync } from 'node:child_process';
import { pythonExecutable } from '../python.js';

const script = process.argv[2];
if (!script || !['generate', 'acquire', 'validate_dxf', 'check_analytical'].includes(script))
  throw new Error('Unknown reference Python script.');
const result = spawnSync(
  pythonExecutable(process.cwd()),
  [`scripts/reference/${script}.py`, ...process.argv.slice(3)],
  { stdio: 'inherit', windowsHide: true },
);
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
