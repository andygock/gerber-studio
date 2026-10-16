import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDxf } from '../apps/web/artwork/dxf';
import {
  dxfLinework,
  outsideDxfPolylines,
  uniqueDxfEdges,
  writeDxfLinework,
} from '../apps/web/artwork/dxf/linework';

// Production output is checked against frozen analytical truth by a separate reader, never by itself.
const directory = mkdtempSync(join(tmpdir(), 'dxf-simplification-'));
try {
  const p = readDxf(readFileSync('tests/fixtures/dxf-simplification/grid.dxf', 'utf8'));
  const drawing = dxfLinework(p, 'mm', p.layers, ['CIRCLE', 'LWPOLYLINE']);
  for (const units of ['mm', 'in'] as const)
    for (const clean of [false, true, 'perimeter'] as const) {
      const file = join(directory, `${units}-${clean}.dxf`);
      writeFileSync(
        file,
        writeDxfLinework(
          clean === 'perimeter'
            ? outsideDxfPolylines(drawing)
            : clean
              ? uniqueDxfEdges(drawing).drawing
              : drawing,
          units,
        ),
      );
      execFileSync(
        '.venv/Scripts/python.exe',
        ['scripts/reference/check_dxf_simplification.py', file, units, String(clean)],
        { stdio: 'inherit' },
      );
    }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
