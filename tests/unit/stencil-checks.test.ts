import { resolveExposures } from '@gerber-studio/geometry';
import { describe, expect, it } from 'vitest';
import { checkStencil, defaultStencilProfile } from '../../apps/web/artwork/stencil-checks';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

const rect = (x: number, width = 2, height = 2) => ({
  polarity: 'dark' as const,
  shape: { kind: 'rectangle' as const, centre: { x, y: 0 }, width, height },
});

// Independent reference: two 2×2 openings with centre separation2.2 leave a0.2 mm metal web.
describe('stencil manufacturability', () => {
  it('checks exact boundary webs, uncertainty and configured blank edges', () => {
    const geometry = resolveExposures([rect(0), rect(2.2)]);
    const profile = {
      ...defaultStencilProfile,
      minimumWebMm: 0.25,
      blank: { min: { x: -1.1, y: -2 }, max: { x: 5, y: 2 } },
    };
    const report = checkStencil(geometry, profile);
    expect(report.complete).toBe(true);
    const web = report.findings.find((f) => f.kind === 'web');
    expect(web?.value).toBeCloseTo(0.2, 8);
    expect(web?.ids).toHaveLength(2);
    expect(web?.severity).toBe('warning');
    expect(report.findings.some((f) => f.kind === 'edge' && Math.abs(f.value - 0.1) < 1e-8)).toBe(
      true,
    );
    expect(
      checkStencil(geometry, { ...profile, minimumWebMm: 0.2 }).findings.find(
        (f) => f.kind === 'web',
      )?.severity,
    ).toBe('uncertain');
  });
  it('detects small openings and sharp corners without asserting approximate corners', () => {
    const geometry = resolveExposures([rect(0, 0.1, 0.1)]);
    const report = checkStencil(geometry, { ...defaultStencilProfile, minimumCornerDegrees: 100 });
    expect(report.findings.some((f) => f.kind === 'area')).toBe(true);
    expect(report.findings.some((f) => f.kind === 'opening')).toBe(true);
    expect(report.findings.filter((f) => f.kind === 'corner')).toHaveLength(4);
    const approximate = checkStencil({ ...geometry, approximated: true }, defaultStencilProfile);
    expect(approximate.note).toContain('Corner checks skipped');
  });
  it('distinguishes ring aperture width from metal web and handles contact', () => {
    const ring = resolveExposures([rect(0, 4, 4), { ...rect(0, 3.8, 3.8), polarity: 'clear' }]);
    const report = checkStencil(ring, defaultStencilProfile);
    expect(
      report.findings.some((f) => f.kind === 'opening' && Math.abs(f.value - 0.1) < 1e-8),
    ).toBe(true);
    expect(report.findings.some((f) => f.kind === 'web')).toBe(false);
    const touching = resolveExposures([
      rect(0),
      { ...rect(2), shape: { ...rect(2).shape, centre: { x: 2, y: 2 } } },
    ]);
    expect(
      checkStencil(touching, defaultStencilProfile).findings.some(
        (f) => f.kind === 'web' && f.value === 0,
      ),
    ).toBe(true);
  });
  it('refuses invalid limits and reports incomplete bounded work', () => {
    const geometry = resolveExposures([rect(0), rect(2.2)]);
    expect(checkStencil(geometry, defaultStencilProfile, 1).complete).toBe(false);
    expect(
      executeReplacementJob({ kind: 'stencilCheck', geometry, profile: defaultStencilProfile }),
    ).toMatchObject({ complete: true, checkedItems: 2 });
    expect(() =>
      checkStencil(geometry, { ...defaultStencilProfile, minimumWebMm: Number.NaN }),
    ).toThrow();
    expect(() =>
      checkStencil(geometry, {
        ...defaultStencilProfile,
        blank: { min: { x: 1, y: 0 }, max: { x: 0, y: 1 } },
      }),
    ).toThrow();
  });
});
