import { containsPoint } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

import { exportGerber } from '../../apps/web/export/gerber';

it('bounds cumulative radial error through transformed repeated ring regeneration', () => {
  const first = interpretGerber(
    '%FSLAX36Y36*%%MOMM*%%ADD10C,2X1*%%LS3*%%LR37*%%LMXY*%D10*%SRX2Y1I10J0*%X0Y0D03*%SR*%M02*',
  ).geometry;
  if (!first) throw new Error('Missing rings');
  for (const g of [first, interpretGerber(exportGerber(first)).geometry]) {
    expect(g?.components).toBe(2);
    expect(g?.holes).toBe(2);
    for (const c of g?.contours ?? []) {
      const radius = c.depth ? 1.5 : 3;
      if (c.kind === 'circle') {
        expect(
          Math.abs(c.radius - radius) +
            Math.hypot(c.centre.x - (c.centre.x > 5 ? 10 : 0), c.centre.y),
        ).toBeLessThanOrEqual(0.0005);
        continue;
      }
      for (const [i, [x, y, b]] of c.vertices.entries()) {
        expect(b).toBe(0);
        const next = c.vertices[(i + 1) % c.vertices.length];
        if (!next) throw new Error('Missing edge');
        const u = x - (x > 5 ? 10 : 0),
          dx = next[0] - x,
          dy = next[1] - y;
        const t = Math.max(0, Math.min(1, -(u * dx + y * dy) / (dx * dx + dy * dy)));
        for (const k of [0, t])
          expect(Math.abs(Math.hypot(u + k * dx, y + k * dy) - radius)).toBeLessThanOrEqual(0.0005);
      }
    }
  }
});

it.each([-999990, 999990])(
  'keeps overlapping circular clearances as a single hole at %s mm through regeneration',
  (datum) => {
    const nm = (mm: number) => (datum + mm) * 1e6;
    const source =
      '%FSLAX66Y66*%%MOMM*%%ADD10R,6X4*%%ADD11C,2*%D10*' +
      `X${nm(0)}Y${nm(0)}D03*%LPC*%D11*X${nm(-0.5)}D03*X${nm(0.5)}D03*M02*`;
    const options = { allowLegacySyntax: false, maxCoordinateMm: 1_000_000 };
    const original = interpretGerber(source, options);
    expect(original.diagnostics).toEqual([]);
    if (!original.geometry) throw new Error('Missing composite geometry');
    const roundTrip = interpretGerber(exportGerber(original.geometry), options);
    expect(roundTrip.diagnostics).toEqual([]);
    for (const geometry of [original.geometry, roundTrip.geometry]) {
      if (!geometry) throw new Error('Missing regenerated geometry');
      // Two unit disks one radius apart have overlap 2π/3 − √3/2.
      const area = 24 - ((4 * Math.PI) / 3 + Math.sqrt(3) / 2);
      const epsilon = 0.0005;
      expect(geometry.components).toBe(1);
      expect(geometry.holes).toBe(1);
      expect(Math.abs(geometry.areaMm2 - area)).toBeLessThan(
        ((8 * Math.PI) / 3) * epsilon + Math.PI * epsilon ** 2,
      );
      expect(containsPoint(geometry, { x: datum, y: datum + Math.sqrt(3) / 2 - epsilon })).toBe(
        false,
      );
      expect(containsPoint(geometry, { x: datum, y: datum + Math.sqrt(3) / 2 + epsilon })).toBe(
        true,
      );
      const hole = geometry.contours.find(({ depth }) => depth % 2);
      expect(hole?.kind).toBe('path');
      if (hole?.kind !== 'path') throw new Error('Missing sampled clearance');
      for (const [index, [x, y]] of hole.vertices.entries()) {
        const next = hole.vertices[(index + 1) % hole.vertices.length];
        if (!next) throw new Error('Missing clearance segment');
        if ((x <= datum && next[0] <= datum) || (x >= datum && next[0] >= datum)) {
          const centre = datum + (x < datum || next[0] < datum ? -0.5 : 0.5);
          const u = x - centre;
          const v = y - datum;
          const dx = next[0] - x;
          const dy = next[1] - y;
          const t = Math.min(1, Math.max(0, -(u * dx + v * dy) / (dx * dx + dy * dy)));
          for (const k of [0, t, 1])
            expect(Math.abs(Math.hypot(u + k * dx, v + k * dy) - 1)).toBeLessThanOrEqual(epsilon);
        }
      }
    }
  },
);

const header = '%FSLAX36Y36*%%MOMM*%G01*';
it.each([
  [1001003, true],
  [1001008, false],
] as const)(
  'checks source arc fuzziness against a straight boundary at %s nm',
  (height, uncertain) => {
    // The nominal semicircle rises to about 1.000002 mm. Its source radial
    // band extends to 1.000004 mm, which leaves 999 nm or 1,004 nm above it.
    const source =
      '%FSLAX36Y36*%%MOMM*%G75*G36*X1000000Y0D02*G03*X-1000004I-1000000J0D01*G01*X-2000000D01*' +
      `Y${height}D01*X2000000D01*Y0D01*X1000000D01*G37*M02*`;
    const result = interpretGerber(source, { allowLegacySyntax: false });
    expect(result.geometry).not.toBeNull();
    expect(result.diagnostics.map(({ code }) => code)).toEqual(
      uncertain ? ['ARC_ROUNDING', 'ARC_CLEARANCE_UNCERTAIN'] : ['ARC_ROUNDING'],
    );
    const warning = result.diagnostics.find(({ code }) => code === 'ARC_CLEARANCE_UNCERTAIN');
    if (uncertain) expect(warning?.span?.startOffset).toBe(source.indexOf('G37'));
    const compatible = interpretGerber(source);
    expect(compatible.diagnostics.map(({ code }) => code)).toEqual(
      result.diagnostics.map(({ code }) => code),
    );
  },
);

const triangle = 'X0Y0D02*X2000000Y0D01*X0Y2000000D01*';
const rectangle = (x: number, y: number, width: number, height: number, reverse = false) => {
  const vertices = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ];
  if (reverse) vertices.reverse();
  return [...vertices, vertices[0]]
    .map(
      (point, index) =>
        `X${(point?.[0] ?? 0) * 1e6}Y${(point?.[1] ?? 0) * 1e6}D0${index === 0 ? 2 : 1}*`,
    )
    .join('');
};
const errors = (source: string) =>
  interpretGerber(source).diagnostics.filter((diagnostic) => diagnostic.severity === 'error');

describe('specification-derived region integrity', () => {
  it.each([
    [
      [0, 0],
      [2, 0],
      [3, 0],
      [2, 0],
      [0, 2],
      [0, 0],
    ],
    [
      [0, 0],
      [2, 0],
      [3, 1],
      [2, 0],
      [0, 2],
      [0, 0],
    ],
    [
      [3, 0],
      [2, 0],
      [0, 2],
      [0, 0],
      [2, 0],
      [3, 0],
    ],
  ])('removes only exact paired linear spikes in compatibility mode (%j)', (...points) => {
    const body = points
      .map(([x, y], index) => `X${(x ?? 0) * 1e6}Y${(y ?? 0) * 1e6}D0${index === 0 ? 2 : 1}*`)
      .join('');
    const source = `${header}G36*${body}G37*M02*`;
    const result = interpretGerber(source);
    expect(errors(source)).toEqual([]);
    expect(result.geometry?.areaMm2).toBe(2);
    expect(result.geometry?.boundsMm).toEqual({ min: { x: 0, y: 0 }, max: { x: 2, y: 2 } });
    expect(
      result.diagnostics.filter((diagnostic) => diagnostic.code === 'LEGACY_REGION_RETRACE'),
    ).toEqual([expect.objectContaining({ severity: 'warning', span: expect.any(Object) })]);
    expect(interpretGerber(source, { allowLegacySyntax: false }).geometry).toBeNull();
  });
  it('removes nested seam spikes without moving the source current point', () => {
    const source =
      '%FSLAX36Y36*%%MOMM*%%ADD10C,1*%D10*G01*G36*X4000000Y0D02*X3000000D01*X2000000D01*X0Y2000000D01*X0Y0D01*X2000000D01*X3000000D01*X4000000D01*G37*D03*M02*';
    const result = interpretGerber(source);
    expect(errors(source)).toEqual([]);
    expect(result.geometry?.areaMm2).toBeCloseTo(2 + Math.PI / 4, 12);
    expect(result.geometry?.sourceOperations?.[1]?.shape).toEqual({
      kind: 'circle',
      centre: { x: 4, y: 0 },
      radius: 0.5,
    });
    expect(
      result.diagnostics.find((diagnostic) => diagnostic.code === 'LEGACY_REGION_RETRACE')?.message,
    ).toContain('2');
  });
  // The exact area is 16−π mm²; for a radius-1 boundary approximated within ε, 2πε+πε² bounds the annular area error used here.
  it('retains a genuine circular cut-in hole rather than cancelling its bridge', () => {
    const source = `${header}G75*G36*X0Y0D02*X4000000Y0D01*Y4000000D01*X0D01*Y2000000D01*X1000000D01*G02X1000000Y2000000I1000000J0D01*G01X0Y2000000D01*Y0D01*G37*M02*`;
    const result = interpretGerber(source);
    expect(errors(source)).toEqual([]);
    if (!result.geometry) throw new Error('Missing cut-in geometry');
    const tolerance = result.geometry.toleranceMm;
    expect(Math.abs(result.geometry.areaMm2 - (16 - Math.PI))).toBeLessThan(
      2 * Math.PI * tolerance + Math.PI * tolerance ** 2,
    );
    expect(result.geometry.approximated).toBe(true);
    expect(result.geometry?.holes).toBe(1);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.code === 'LEGACY_REGION_RETRACE'),
    ).toBe(false);
  });
  it('ignores redundant linear region draws with one compatibility warning per region', () => {
    const source = `${header}G36*X0Y0D02*X2000000Y0D01*D01*X2000000D01*Y0D01*X0Y2000000D01*X0Y0D01*D01*D02*G37*M02*`;
    const result = interpretGerber(source);
    expect(errors(source)).toEqual([]);
    expect(result.geometry?.areaMm2).toBe(2);
    expect(result.geometry?.contours).toHaveLength(1);
    expect(
      result.diagnostics.filter((diagnostic) => diagnostic.code === 'LEGACY_REGION_NOOP'),
    ).toEqual([
      expect.objectContaining({
        severity: 'warning',
        span: expect.any(Object),
        message: expect.stringContaining('4'),
      }),
    ]);
    const strict = interpretGerber(source, { allowLegacySyntax: false });
    expect(strict.geometry).toBeNull();
    expect(strict.diagnostics.some((diagnostic) => diagnostic.code === 'INVALID_REGION')).toBe(
      true,
    );
  });
  it('applies the same line integrity rules to macro outlines before rotation', () => {
    const source = (points: number[][]) =>
      `%FSLAX36Y36*%%MOMM*%%AMOutline*4,1,${points.length - 1},${points.flat().join(',')},0*%%ADD10Outline*%D10*X0Y0D03*M02*`;
    const valid = source([
      [0, 0],
      [2, 0],
      [0, 2],
      [0, 0],
    ]);
    expect(errors(valid)).toEqual([]);
    expect(interpretGerber(valid).geometry?.areaMm2).toBe(2);
    const crossing = source([
      [0, 0],
      [4, 0],
      [1, 3],
      [4, 3],
      [0, 1],
      [0, 0],
    ]);
    expect(interpretGerber(crossing).geometry).toBeNull();
    expect(errors(crossing).some((diagnostic) => diagnostic.code === 'UNSUPPORTED_APERTURE')).toBe(
      true,
    );
    const zeroEdge = source([
      [0, 0],
      [2, 0],
      [2, 0],
      [0, 2],
      [0, 0],
    ]);
    expect(errors(zeroEdge)).toEqual([]);
    expect(interpretGerber(zeroEdge).geometry?.areaMm2).toBe(2);
    expect(interpretGerber(zeroEdge, { allowLegacySyntax: false }).geometry).toBeNull();
    const cutIn = source([
      [0, 0],
      [6, 0],
      [6, 6],
      [0, 6],
      [0, 2],
      [2, 2],
      [2, 4],
      [4, 4],
      [4, 2],
      [2, 2],
      [0, 2],
      [0, 0],
    ]);
    expect(errors(cutIn)).toEqual([]);
    expect(interpretGerber(cutIn).geometry?.areaMm2).toBe(32);
    expect(interpretGerber(cutIn).geometry?.holes).toBe(1);
  });
  it.each([
    ['%SFA2B3*%', 36],
    ['%MIA1B0*%', 6],
    ['%IR90*%', 6],
  ])('preserves independent contour union through %s', (transform, area) => {
    const source = `${transform}${header}G36*${rectangle(0, 0, 2, 2)}${rectangle(1, 0, 2, 2)}G37*M02*`;
    expect(errors(source)).toEqual([]);
    expect(interpretGerber(source).geometry?.areaMm2).toBe(area);
    expect(interpretGerber(source).geometry?.holes).toBe(0);
  });
  it.each([
    [
      [0, 0],
      [4, 0],
      [1, 3],
      [4, 3],
      [0, 1],
      [0, 0],
    ],
    [
      [0, 0],
      [4, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [0, 0],
    ],
    [
      [0, 0],
      [2, 0],
      [1, 1],
      [2, 2],
      [0, 2],
      [1, 1],
      [0, 0],
    ],
  ])('rejects invalid line walks before filling (%j)', (...points) => {
    const body = points
      .map(([x, y], index) => `X${(x ?? 0) * 1e6}Y${(y ?? 0) * 1e6}D0${index === 0 ? 2 : 1}*`)
      .join('');
    const source = `${header}G36*${body}G37*M02*`;
    expect(interpretGerber(source).geometry).toBeNull();
    expect(errors(source).some((diagnostic) => diagnostic.code === 'INVALID_REGION')).toBe(true);
  });
  it('retains a valid horizontal cut-in hole and rejects a diagonal bridge', () => {
    const points = [
      [0, 0],
      [6, 0],
      [6, 6],
      [0, 6],
      [0, 2],
      [2, 2],
      [2, 4],
      [4, 4],
      [4, 2],
      [2, 2],
      [0, 2],
      [0, 0],
    ];
    const source = (vertices: number[][]) =>
      `${header}G36*${vertices.map(([x, y], index) => `X${(x ?? 0) * 1e6}Y${(y ?? 0) * 1e6}D0${index === 0 ? 2 : 1}*`).join('')}G37*M02*`;
    expect(errors(source(points))).toEqual([]);
    expect(interpretGerber(source(points)).geometry?.areaMm2).toBe(32);
    expect(interpretGerber(source(points)).geometry?.holes).toBe(1);
    const diagonal = points.map((point, index) => [
      point[0] ?? 0,
      index === 4 || index === 10 ? 1 : (point[1] ?? 0),
    ]);
    expect(interpretGerber(source(diagonal)).geometry).toBeNull();
  });
  it.each(['%FSLIX36Y36*%%MOMM*%', '%FSLIX36Y36*%%MOIN*%'])(
    'closes incremental source decimals exactly under %s',
    (format) => {
      const source = `${format}G01*G36*X0Y0D02*X100000D01*X200000Y100000D01*X-300000Y-100000D01*G37*M02*`;
      expect(errors(source)).toEqual([]);
      const scale = format.includes('MOIN') ? 25.4 : 1;
      expect(interpretGerber(source).geometry?.areaMm2).toBeCloseTo(0.005 * scale ** 2, 12);
    },
  );
  it('closes explicit decimal incremental coordinates without epsilon closure', () => {
    const prefix = '%FSLIX36Y36*%%MOMM*%G01*G36*X0Y0D02*X0.1D01*X0.2Y0.1D01*';
    expect(errors(`${prefix}X-0.3Y-0.1D01*G37*M02*`)).toEqual([]);
    expect(interpretGerber(`${prefix}X-0.299999999999Y-0.1D01*G37*M02*`).geometry).toBeNull();
  });
  it('rejects unbounded explicit-coordinate precision before exact arithmetic', () => {
    const source = `${header}G36*X0.${'0'.repeat(1025)}1Y0D02*G37*M02*`;
    expect(errors(source).some((diagnostic) => diagnostic.code === 'RESOURCE_LIMIT')).toBe(true);
  });
  it.each([false, true])(
    'unions overlapping contours independently of direction (reverse=%s)',
    (reverse) => {
      const source = `${header}G36*${rectangle(0, 0, 2, 2)}${rectangle(1, 0, 2, 2, reverse)}G37*M02*`;
      expect(errors(source)).toEqual([]);
      const geometry = interpretGerber(source).geometry;
      expect(geometry?.areaMm2).toBe(6);
      expect(geometry?.holes).toBe(0);
      expect(geometry?.components).toBe(1);
      expect(geometry?.boundsMm).toEqual({ min: { x: 0, y: 0 }, max: { x: 3, y: 2 } });
      expect(geometry?.sourceOperations).toHaveLength(2);
      const clear = `${header}G36*${rectangle(-1, -1, 10, 10)}G37*%LPC*%G36*${rectangle(0, 0, 2, 2)}${rectangle(1, 0, 2, 2, reverse)}G37*M02*`;
      expect(errors(clear)).toEqual([]);
      expect(interpretGerber(clear).geometry?.areaMm2).toBe(94);
      expect(interpretGerber(clear).geometry?.holes).toBe(1);
    },
  );
  it.each([
    [rectangle(0, 0, 4, 4) + rectangle(1, 1, 2, 2), 16],
    [rectangle(0, 0, 2, 2) + rectangle(0, 0, 2, 2), 4],
  ])('does not turn nested or coincident contours into holes', (contours, area) => {
    const source = `${header}G36*${contours}G37*M02*`;
    expect(errors(source)).toEqual([]);
    expect(interpretGerber(source).geometry?.areaMm2).toBe(area);
    expect(interpretGerber(source).geometry?.holes).toBe(0);
  });
  // Ucamco 2026.05 §4.10 finalises only explicitly closed drawn contours; G37/D02 do not add a closing edge, so even an otherwise valid open programme must fail with null geometry.
  it.each(['G37*', 'D02*G37*', 'X9000000Y9000000D02*G37*'])(
    'rejects an open contour terminated by %s',
    (ending) => {
      const source = `${header}G36*${triangle}${ending}M02*`;
      expect(interpretGerber(source).geometry).toBeNull();
      expect(errors(source)).toContainEqual(expect.objectContaining({ code: 'INVALID_REGION' }));
      expect(errors(source).some((diagnostic) => diagnostic.span)).toBe(true);
    },
  );
  it('rejects an open later contour without returning earlier material', () => {
    const source = `${header}G36*${triangle}X0Y0D01*${triangle}G37*M02*`;
    expect(interpretGerber(source).geometry).toBeNull();
    expect(errors(source).some((diagnostic) => diagnostic.code === 'INVALID_REGION')).toBe(true);
  });
  // The nonzero 1e-12 mm source offset is below the 1 nm Boolean grid; test closure before quantisation without epsilon repair.
  it('requires the closing endpoint to coincide exactly, even below the clipping grid', () => {
    const source =
      '%FSLAX36Y36*%%MOMM*%G01*G36*X0Y0D02*X2000000Y0D01*X0Y2000000D01*X0.000000000001Y0D01*G37*M02*';
    expect(
      interpretGerber(source).parseResult.diagnostics.filter(
        (diagnostic) => diagnostic.severity === 'error',
      ),
    ).toEqual([]);
    expect(interpretGerber(source).geometry).toBeNull();
    expect(errors(source).some((diagnostic) => diagnostic.code === 'INVALID_REGION')).toBe(true);
  });
  it('retains explicitly closed material after any move-only pending starts', () => {
    const source = `${header}G36*X9000000Y9000000D02*${triangle}X0Y0D01*D02*X9000000Y9000000D02*G37*M02*`;
    expect(errors(source)).toEqual([]);
    const geometry = interpretGerber(source).geometry;
    expect(geometry?.areaMm2).toBe(2);
    expect(geometry?.boundsMm).toEqual({ min: { x: 0, y: 0 }, max: { x: 2, y: 2 } });
    expect(geometry?.components).toBe(1);
    expect(geometry?.holes).toBe(0);
  });
  it('checks curved contour closure and preserves a closed two-semicircle disc', () => {
    const start = `${header}G75*G36*X1000000Y0D02*G03X-1000000Y0I-1000000J0D01*`;
    expect(interpretGerber(`${start}G37*M02*`).geometry).toBeNull();
    const source = `${start}X1000000Y0I1000000J0D01*G37*M02*`;
    expect(errors(source)).toEqual([]);
    expect(interpretGerber(source).geometry?.areaMm2).toBeCloseTo(Math.PI, 12);
  });
});

it('admits a sole full region arc but rejects an attached loop without a cut-in', () => {
  const start = header + 'G75*G36*X1000000Y0D02*G03*X1000000Y0I-1000000J0D01*';
  const strict = { allowLegacySyntax: false };
  expect(interpretGerber(start + 'G37*M02*', strict).geometry?.areaMm2).toBeCloseTo(Math.PI, 2);
  expect(
    interpretGerber(
      start + 'G01*X2000000Y0D01*Y1000000D01*X1000000Y0D01*G37*M02*',
      strict,
    ).diagnostics.some((d) => d.code === 'INVALID_REGION'),
  ).toBe(true);
});

it('distinguishes an interior curved tangency from a micrometre clearance', () => {
  const source =
    '%FSLAX26Y26*%%MOMM*%G75*G01*G36*X0Y3000000D02*X6000000D01*Y6000000D01*G02*X0I-3000000J0D01*G01*Y3000000D01*G37*M02*';
  expect(errors(source).length).toBeGreaterThan(0);
  expect(errors(source.replaceAll('Y3000000', 'Y2999000'))).toEqual([]);
});

it.each([
  '%FSLAX26Y26*%%MOMM*%G75*G01*G36*X0Y0D02*G02*X6000000I3000000J0D01*G01*Y6000000D01*G02*X0I-3000000J0D01*G01*Y0D01*G37*M02*',
  '%FSLAX26Y26*%%MOMM*%G75*G01*G36*X0Y0D02*X3000000Y3000000D01*X6000000Y0D01*Y6000000D01*G02*X0I-3000000J0D01*G01*Y0D01*G37*M02*',
])('rejects contact on a curved interior', (source) => {
  expect(errors(source).length).toBeGreaterThan(0);
});

it('enforces the modern contour clearance at the one micrometre boundary', () => {
  const source = '%FSLAX26Y26*%%MOMM*%G01*G36*X0Y0D02*X500D01*Y2000000D01*X0D01*Y0D01*G37*M02*';
  const strict = { allowLegacySyntax: false };
  expect(interpretGerber(source, strict).geometry).toBeNull();
  expect(interpretGerber(source.replace('X500', 'X1000'), strict).geometry?.areaMm2).toBeCloseTo(
    0.002,
    9,
  );
});

it('distinguishes a four-arc self-join from two touching contours', () => {
  const source =
    '%FSLAX26Y26*%%MOMM*%G75*G03*G36*X0Y0D02*X2000000I1000000J0D01*X0I-1000000J0D01*X-2000000I-1000000J0D01*X0I1000000J0D01*G37*M02*';
  expect(errors(source).length).toBeGreaterThan(0);
  expect(errors(source.replace('X-2000000', 'X0Y0D02*X-2000000'))).toEqual([]);
});

it.each([-1, 1])('distinguishes near-full and short arcs with a %s nm endpoint offset', (dy) => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%ADD10C,0.01*%D10*G75*G03*X1000000Y0D02*X1000000Y' +
    dy +
    'I-1000000J0D01*M02*';
  const first = interpretGerber(source, { allowLegacySyntax: false }).geometry;
  if (!first) throw new Error('Missing arc');
  for (const g of [
    first,
    interpretGerber(exportGerber(first), { allowLegacySyntax: false }).geometry,
  ]) {
    expect(g?.components).toBe(1);
    expect(g?.holes).toBe(dy < 0 ? 1 : 0);
    expect(
      Math.abs((g?.boundsMm?.min.x ?? Infinity) - (dy < 0 ? -1.005 : 0.995)),
    ).toBeLessThanOrEqual(0.0005);
  }
});

it('preserves the open ends of a near-full stroke on a large track', () => {
  const source =
    '%FSLAX66Y66*%%MOMM*%%ADD10C,0.00002*%D10*G75*G03*X950000000000Y40D02*Y-40I-950000000000J-40D01*M02*';
  const result = interpretGerber(source, { allowLegacySyntax: false, maxCoordinateMm: 1_000_000 });
  expect(result.diagnostics).toEqual([]);
  const geometry = result.geometry;
  if (!geometry) throw new Error('Missing near-full arc');
  // The endpoint separation is 80 nm. The two 10 nm end caps leave 60 nm open.
  expect(geometry.components).toBe(1);
  expect(geometry.holes).toBe(0);
  expect(geometry.boundsMm?.min.x).toBeCloseTo(-950000.00001, 6);
  expect(geometry.boundsMm?.max.x).toBeCloseTo(950000.00001, 6);
  const regenerated = interpretGerber(exportGerber(geometry), {
    allowLegacySyntax: false,
    maxCoordinateMm: 1_000_000,
  });
  expect(regenerated.diagnostics).toEqual([]);
  expect(regenerated.geometry?.contours).toEqual(geometry.contours);
});

it.each([-1000, 0, 1000])('preserves conductor contact across a %s nm gap', (gap) => {
  const first = interpretGerber(
    '%FSLAX36Y36*%%MOMM*%%ADD10R,1X0.001*%D10*X0Y0D03*X' + (1000000 + gap) + 'Y0D03*M02*',
  ).geometry;
  if (!first) throw new Error('Missing conductors');
  for (const g of [
    first,
    interpretGerber(exportGerber(first), { allowLegacySyntax: false }).geometry,
  ]) {
    expect(g?.components).toBe(gap > 0 ? 2 : 1);
    expect(g?.holes).toBe(0);
    expect(g?.areaMm2).toBeCloseTo((2 + Math.min(0, gap) / 1e6) * 0.001, 10);
  }
});
