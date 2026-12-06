import { containsPoint, type GeometryDocument } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';
import { exportGerber, exportGerberLayers } from '../../apps/web/export/gerber';

// Independently authored command streams based on the May 2026 worked examples.
// Areas come from planar geometry. Tolerances allow for curve sampling and the 1 nm output grid.
const header = '%FSLAX36Y36*%%MOMM*%';
const modern = { allowLegacySyntax: false };
const program = (body: string) => `${header}${body}M02*`;

type Point = readonly [number, number];
type Image = {
  area: number;
  bounds: readonly [number, number, number, number];
  holes: number;
  components: number;
  areaTolerance?: number;
};

const coordinates = ([x, y]: Point) => `X${x * 1_000_000}Y${y * 1_000_000}`;
const contour = ([start, ...points]: readonly [Point, ...Point[]]) =>
  `${coordinates(start)}D02*${[...points, start].map((point) => `${coordinates(point)}D01*`).join('')}`;
const rectangle = (left: number, bottom: number, right: number, top: number) =>
  contour([
    [left, bottom],
    [right, bottom],
    [right, top],
    [left, top],
  ]);
const region = (...contours: string[]) => `G01*G36*${contours.join('')}G37*`;

function image(source: string): GeometryDocument {
  const result = interpretGerber(source, modern);
  expect(result.diagnostics.filter(({ severity }) => severity === 'error')).toEqual([]);
  if (!result.geometry) throw new Error('The worked example did not produce geometry.');
  return result.geometry;
}

function checkImage(geometry: GeometryDocument, expected: Image) {
  expect(Math.abs(geometry.areaMm2 - expected.area)).toBeLessThan(expected.areaTolerance ?? 1e-8);
  expect(geometry.holes).toBe(expected.holes);
  expect(geometry.components).toBe(expected.components);
  if (!geometry.boundsMm) throw new Error('The worked example did not produce bounds.');
  const { min, max } = geometry.boundsMm;
  for (const [index, value] of [min.x, min.y, max.x, max.y].entries())
    expect(value).toBeCloseTo(expected.bounds[index] ?? NaN, 3);
}

function checkRegeneration(body: string, expected: Image) {
  const source = program(body);
  const imported = image(source);
  checkImage(imported, expected);
  const regenerated = exportGerber(imported);
  expect(regenerated).not.toBe(source);
  checkImage(image(regenerated), expected);
}

describe('May 2026 worked examples', () => {
  it('§4.3 instantiates standard and named templates', () => {
    // The five disjoint flashes are a disc, square minus disc, stadium minus disc,
    // regular hexagon of circumradius 2, and a 2 × 1 macro rectangle.
    checkRegeneration(
      '%AMTile*21,1,2,1,0,0,0*%%ADD10C,2*%%ADD11R,4X4X2*%%ADD12O,6X2X1*%' +
        '%ADD13P,4X6*%%ADD14Tile*%D10*X0Y0D03*D11*X8000000D03*D12*X16000000D03*' +
        'D13*X24000000D03*D14*X32000000D03*',
      {
        areaTolerance: 0.00001,
        area: 26 + (3 * Math.PI) / 4 + 6 * Math.sqrt(3),
        bounds: [-1, -2, 33, 2],
        holes: 2,
        components: 5,
      },
    );
  });

  it.each([
    ['fixed diameters', '%AMFixed*1,1,6,0,0*1,0,2,0,0*%%ADD10Fixed*%', [0, 0]],
    [
      'bound diameters and centre',
      '%AMBound*1,1,$1,$3,$4*1,0,$2,$3,$4*%%ADD10Bound,6X2X1X-1*%',
      [1, -1],
    ],
    [
      'computed diameter',
      '%AMComputed*$3=$1/$2*1,1,$1,0,0*1,0,$3,0,0*%%ADD10Computed,6X3*%',
      [0, 0],
    ],
  ] as const)('§4.5.5 produces the same annulus with %s', (_name, definitions, [x, y]) => {
    // Annulus with outer radius 3 and inner radius 1, with a possible translation.
    checkRegeneration(`${definitions}D10*X0Y0D03*`, {
      area: 8 * Math.PI,
      bounds: [x - 3, y - 3, x + 3, y + 3],
      holes: 1,
      components: 1,
    });
  });

  it('§4.5.5 composes and rotates a rounded rectangle', () => {
    // A 6 × 4 rectangle with radius-1 corners loses 4 − π mm². Rotation exchanges its extents.
    checkRegeneration(
      '%AMRounded*$4=$1/2-$3*$5=$2/2-$3*21,1,$1-2x$3,$2,0,0,90*' +
        '21,1,$1,$2-2x$3,0,0,90*1,1,2x$3,$4,$5,90*1,1,2x$3,-$4,$5,90*' +
        '1,1,2x$3,-$4,-$5,90*1,1,2x$3,$4,-$5,90*%%ADD10Rounded,6X4X1*%D10*X0Y0D03*',
      { area: 20 + Math.PI, bounds: [-2, -3, 2, 3], holes: 0, components: 1, areaTolerance: 0.004 },
    );
  });

  it('§4.8 runs move, linear, circular, omitted-axis and flash operations in order', () => {
    // Two 2 mm straight segments and a unit quarter-circle form a tangent path of width 1 mm.
    // Its end caps and the separate disc each add π/4 mm². A same-point flash adds no new material.
    checkRegeneration(
      '%ADD10C,1*%D10*X0Y0D02*G01*X2000000D01*G75*G03*X3000000Y1000000I0J1000000D01*' +
        'G01*Y3000000D01*D03*X6000000D03*',
      {
        area: 4 + Math.PI,
        bounds: [-0.5, -0.5, 6.5, 3.5],
        holes: 0,
        components: 2,
        areaTolerance: 0.006,
      },
    );
  });

  it('§4.9 applies replacement mirror, rotation and scaling to one block definition', () => {
    // The 2 × 1 rectangles have radius-0.25 holes. Three copies have unit scale and the fourth
    // has scale 2, giving total area 7 times the original. Transformed centres are (2,1),
    // (9,-2), (2,9) and (12,6), with 90° rotation on the second and fourth copies.
    checkRegeneration(
      '%ADD10R,2X1*%%ADD11C,0.5*%%ABD20*%D10*X2000000Y1000000D03*%LPC*%D11*D03*%AB*%' +
        '%LPD*%D20*X0Y0D03*%LMX*%%LR90*%X10000000Y0D03*%LMY*%%LR0*%X0Y10000000D03*' +
        '%LMXY*%%LR90*%%LS2*%X10000000Y10000000D03*',
      {
        area: 7 * (2 - Math.PI / 16),
        bounds: [1, -3, 13, 9.5],
        holes: 4,
        components: 4,
        areaTolerance: 0.003,
      },
    );
  });

  describe('§4.10.4 region examples', () => {
    const square = rectangle(0, 0, 2, 2);
    it.each([
      ['one contour', region(square), 4, [0, 0, 2, 2], 0, 1],
      ['separate contours', region(square, rectangle(3, 0, 5, 2)), 8, [0, 0, 5, 2], 0, 2],
      [
        'overlap of one square millimetre',
        region(square, rectangle(1, 1, 3, 3)),
        7,
        [0, 0, 3, 3],
        0,
        1,
      ],
      ['shared edge', region(square, rectangle(2, 0, 4, 2)), 8, [0, 0, 4, 2], 0, 1],
      ['collinear overlap', region(square, rectangle(1, 0, 3, 2)), 6, [0, 0, 3, 2], 0, 1],
      [
        'clear region inside dark material',
        `${region(rectangle(0, 0, 5, 5))}%LPC*%${region(rectangle(1, 1, 3, 3))}`,
        21,
        [0, 0, 5, 5],
        1,
        1,
      ],
      [
        'coincident bridge between disjoint squares',
        region(
          contour([
            [0, 1],
            [-2, 1],
            [-2, 2],
            [-4, 2],
            [-4, 0],
            [-2, 0],
            [-2, 1],
            [0, 1],
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 2],
          ]),
        ),
        8,
        [-4, 0, 2, 2],
        0,
        2,
      ],
      [
        'two horizontal cut-ins to 2 × 2 holes',
        region(
          contour([
            [0, 0],
            [8, 0],
            [8, 8],
            [0, 8],
            [0, 6],
            [2, 6],
            [2, 7],
            [4, 7],
            [4, 5],
            [2, 5],
            [2, 6],
            [0, 6],
            [0, 2],
            [2, 2],
            [2, 3],
            [4, 3],
            [4, 1],
            [2, 1],
            [2, 2],
            [0, 2],
          ]),
        ),
        56,
        [0, 0, 8, 8],
        2,
        1,
      ],
    ] as const)(
      'fills %s independently before composing the image',
      (_name, body, area, bounds, holes, components) => {
        checkRegeneration(body, { area, bounds, holes, components });
      },
    );

    it('retains a circular hole at the end of a simple cut-in', () => {
      // The coincident vertical bridge contributes no area. The full arc removes a disc
      // with radius 1 from the 4 × 4 square. Only the hole boundary needs chord sampling.
      checkRegeneration(
        'G75*G01*G36*X0Y0D02*X2000000D01*Y1000000D01*G02*I0J1000000D01*' +
          'G01*Y0D01*X4000000D01*Y4000000D01*X0D01*Y0D01*G37*',
        { area: 16 - Math.PI, bounds: [0, 0, 4, 4], holes: 1, components: 1, areaTolerance: 0.003 },
      );
    });

    it('rejects a diagonal bridge even when its two traversals coincide exactly', () => {
      const diagonal = contour([
        [0, 0],
        [8, 0],
        [8, 8],
        [0, 8],
        [0, 5],
        [2, 6],
        [2, 7],
        [4, 7],
        [4, 5],
        [2, 5],
        [2, 6],
        [0, 5],
      ]);
      const result = interpretGerber(program(region(diagonal)), modern);
      expect(result.geometry).toBeNull();
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({ code: 'INVALID_REGION', span: expect.any(Object) }),
      );
    });
  });

  it('§6.9 reads a component body, key pin, other pin and zero-size local fiducial', () => {
    const source = program(
      '%TF.FileFunction,Component,L1,Top*%%TF.FilePolarity,Positive*%' +
        '%TA.AperFunction,ComponentMain*%%ADD10C,0.3*%' +
        '%TA.AperFunction,ComponentOutline,Courtyard*%%ADD11C,0.1*%' +
        '%TA.AperFunction,ComponentPin*%%ADD12P,0.36X4*%%ADD13C,0.1*%' +
        '%TA.AperFunction,FiducialPad,Local*%%ADD14C,0*%%TD*%' +
        '%TO.C,J7*%%TO.CFtp,FixtureConnector*%%TO.CVal,Connector*%%TO.CMnt,SMD*%%TO.CRot,90*%' +
        'D10*X0Y0D03*D11*G01*' +
        rectangle(-3, -2, 3, 2) +
        'D12*%TO.P,J7,1*%X0Y1000000D03*D13*%TO.P,J7,2*%X0Y-1000000D03*%TD*%' +
        '%TO.C,J7*%D14*X2000000Y1000000D03*%TD*%',
    );
    const interpreted = interpretGerber(source, modern);
    expect(interpreted.diagnostics).toEqual(
      interpreted.objects.slice(1, 7).map(({ span }) => ({
        span,
        severity: 'warning',
        code: 'OBJECT_SEMANTICS',
        message: 'Component characteristics require a ComponentMain flash.',
      })),
    );
    expect(interpreted.fileAttributes['.FileFunction']).toEqual(['Component', 'L1', 'Top']);
    expect(
      interpreted.objects
        .filter(({ flash }) => flash)
        .map((object) => [
          object.apertureAttributes['.AperFunction'],
          object.objectAttributes['.P'] ?? object.objectAttributes['.C'],
          object.flash?.origin,
        ]),
    ).toEqual([
      [['ComponentMain'], ['J7'], { x: 0, y: 0 }],
      [['ComponentPin'], ['J7', '1'], { x: 0, y: 1 }],
      [['ComponentPin'], ['J7', '2'], { x: 0, y: -1 }],
      [['FiducialPad', 'Local'], ['J7'], { x: 2, y: 1 }],
    ]);
    expect(interpreted.objects[0]?.objectAttributes['.CRot']).toEqual(['90']);
    expect(interpreted.objects[0]?.objectAttributes['.CFtp']).toEqual(['FixtureConnector']);
    if (!interpreted.geometry) throw new Error('The component example did not produce geometry.');
    // The 0.1 mm courtyard stroke covers 2 + (π − 4) × 0.05² mm².
    const expected: Image = {
      area: 2 + (Math.PI - 4) * 0.0025 + Math.PI * (0.15 ** 2 + 0.05 ** 2) + 0.0648,
      bounds: [-3.05, -2.05, 3.05, 2.05],
      holes: 1,
      components: 4,
      areaTolerance: 0.002,
    };
    checkImage(interpreted.geometry, expected);
    expect(containsPoint(interpreted.geometry, { x: 2, y: 1 })).toBe(false);
    const regenerated = exportGerberLayers([
      {
        geometry: interpreted.geometry,
        visible: true,
        attributes: interpreted.fileAttributes,
        artworkEdited: true,
      },
    ]);
    expect(regenerated).not.toBe(source);
    checkImage(image(regenerated), expected);
    expect(interpretGerber(regenerated, modern).fileAttributes['.FileFunction']).toEqual([
      'Component',
      'L1',
      'Top',
    ]);
  });
});
