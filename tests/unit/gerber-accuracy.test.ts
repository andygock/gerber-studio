import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { exportGerber } from '../../apps/web/export/gerber';

// Independent affine expectation. Reflect a local offset, rotate anticlockwise,
// scale uniformly, then add the flash location. Each boundary extremum is
// one radius from that centre. Physical tolerance includes regeneration.
it.each(['MM', 'IN'] as const)('checks six FS widths and all mirror states in %s', (units) => {
  const mm = units === 'MM' ? 1 : 25.4;
  for (let width = 1; width <= 6; width++) {
    for (const mirror of ['N', 'X', 'Y', 'XY']) {
      for (const degrees of [0, 37, 90, 179, 270]) {
        const source = `%FSLAX${width}6Y${width}6*%%MO${units}*%%AMOffset*1,1,0.04,0.07,-0.03,0*%%ADD10Offset*%%LM${mirror}*%%LR${degrees}*%%LS2.5*%D10*X1234567Y-2345678D03*M02*`;
        const angle = (degrees * Math.PI) / 180;
        const dx = mirror.includes('X') ? -0.07 : 0.07,
          dy = mirror.includes('Y') ? 0.03 : -0.03;
        const x = mm * (1.234567 + 2.5 * (dx * Math.cos(angle) - dy * Math.sin(angle)));
        const y = mm * (-2.345678 + 2.5 * (dx * Math.sin(angle) + dy * Math.cos(angle)));
        const r = mm * 0.05;
        const options = { allowLegacySyntax: false };
        const base = interpretGerber(source, options);
        if (!base.geometry) throw new Error(JSON.stringify(base.diagnostics));
        for (const result of [base, interpretGerber(exportGerber(base.geometry), options)]) {
          const g = result.geometry;
          if (!g?.boundsMm) throw new Error(JSON.stringify(result.diagnostics));
          expect(g.components).toBe(1);
          expect(g.holes).toBe(0);
          const { min, max } = g.boundsMm;
          expect(
            Math.max(
              Math.abs(min.x - x + r),
              Math.abs(min.y - y + r),
              Math.abs(max.x - x - r),
              Math.abs(max.y - y - r),
            ),
          ).toBeLessThanOrEqual(0.0005);
          expect(Math.abs(g.areaMm2 - Math.PI * r * r)).toBeLessThanOrEqual(
            Math.PI * ((r + 0.0005) ** 2 - r * r),
          );
        }
      }
    }
  }
});
