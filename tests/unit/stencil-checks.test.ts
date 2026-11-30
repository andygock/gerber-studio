import { resolveExposures } from '@gerber-studio/geometry';
import { describe, expect, it } from 'vitest';
import { transformGeometry } from '../../apps/web/artwork/replacement';
import {
  checkStencil,
  defaultStencilProfile,
  editStencilThickness,
} from '../../apps/web/artwork/stencil-checks';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

const rect = (x: number, width = 2, height = 2) => ({
  polarity: 'dark' as const,
  shape: { kind: 'rectangle' as const, centre: { x, y: 0 }, width, height },
});

// Independent reference: two 2×2 openings with centre separation2.2 leave a0.2 mm metal web.
describe('stencil manufacturability', () => {
  it('screens the local short side of a rotated aperture at the foil-derived limit', () => {
    const geometry = transformGeometry(resolveExposures([rect(0, 0.22, 1)]), {
      angle: Math.PI / 4,
      translation: { x: 0, y: 0 },
    });
    const profile = editStencilThickness(defaultStencilProfile, 0.15);
    expect(profile.minimumWebMm).toBe(0.165);
    expect(profile.minimumOpeningMm).toBe(0.225);
    const finding = checkStencil(geometry, profile).findings.find(
      (f) => f.message === 'Opening width below limit',
    );
    expect(finding?.value).toBeCloseTo(0.22, 8);
    expect(finding?.limit).toBe(0.225);
    expect(checkStencil(geometry, defaultStencilProfile).findings).toEqual([]);
  });
  it('checks exact boundary webs and configured blank edges against their limits', () => {
    const geometry = resolveExposures([rect(0), rect(2.2)]);
    const profile = {
      ...defaultStencilProfile,
      minimumWebMm: 0.25,
      minimumEdgeMm: 0.2,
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
      ),
    ).toBeUndefined();
  });
  it('ignores the recorded tolerance by default but still flags measured undersize openings', () => {
    // With a 0.2 mm limit, 0.3 mm only trips the check if the ±0.11 mm allowance is applied.
    const geometry = {
      ...resolveExposures([rect(0, 0.3), rect(4, 0.15)]),
      approximated: true,
      toleranceMm: 0.055,
    };
    const report = executeReplacementJob({
      kind: 'stencilCheck',
      geometry,
      profile: defaultStencilProfile,
    });
    expect(report).toMatchObject({
      findings: [
        {
          ids: ['item-1'],
          kind: 'opening',
          message: 'Opening world-axis span below limit',
          severity: 'warning',
          uncertainty: 0,
        },
        {
          ids: ['item-1'],
          kind: 'opening',
          message: 'Narrow opening between non-adjacent boundaries',
          severity: 'warning',
          uncertainty: 0,
        },
      ],
    });
  });
  it('detects small openings and sharp corners without asserting approximate corners', () => {
    const geometry = resolveExposures([rect(0, 0.1, 0.1)]);
    const profile = { ...defaultStencilProfile, minimumAreaMm2: 0.04, minimumCornerDegrees: 100 };
    const report = checkStencil(geometry, profile);
    expect(report.findings.some((f) => f.kind === 'area')).toBe(true);
    expect(report.findings.some((f) => f.kind === 'opening')).toBe(true);
    expect(report.findings.filter((f) => f.kind === 'corner')).toHaveLength(4);
    const approximate = checkStencil({ ...geometry, approximated: true }, profile);
    expect(approximate.note).toContain('Corner checks skipped');
  });
  it.each([
    [0.53, true],
    [0.56, false],
  ])('screens the metal web at %s mm centre spacing with the default profile', (spacing, warns) => {
    // Two 0.4 mm openings leave a 0.13 or 0.16 mm gap, on either side of the 0.15 mm limit.
    const geometry = resolveExposures([rect(0, 0.4), rect(spacing, 0.4)]);
    const report = checkStencil(geometry, defaultStencilProfile);
    expect(report.complete).toBe(true);
    expect(report.findings.some((f) => f.kind === 'web' && f.severity === 'warning')).toBe(warns);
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
