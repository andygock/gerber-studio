// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import {
  type GeometryDocument,
  resolveShapes,
  SelectionIndex,
  selectionItems,
} from '@gerber-studio/geometry';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream, StandardFonts } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import {
  centroidMirror,
  centroidSelection,
  countCentroidGroupShapes,
  transformCentroids,
} from '../../apps/web/pick-and-place/geometry';
import { parseCentroidText, readCentroidFile } from '../../apps/web/pick-and-place/import';
import { drawCentroidMap, layoutCentroidMap } from '../../apps/web/pick-and-place/leader-map';
import {
  leaderCrossesBounds,
  leadersCross,
  mapArtworkBounds,
  mapRouteObstacles,
  routeArtworkCrossings,
} from '../../apps/web/pick-and-place/leader-routing';
import { exportCentroidMapPdf } from '../../apps/web/pick-and-place/map-print';
import { exportCentroidMapSvg } from '../../apps/web/pick-and-place/map-svg';
import { centroidBounds } from '../../apps/web/pick-and-place/model';
import { drawCentroids, drawLocatedCentroids } from '../../apps/web/pick-and-place/overlay';
import { convertCentroidUnits, suggestCentroidUnit } from '../../apps/web/pick-and-place/units';
import { parseCentroidsInWorker } from '../../apps/web/pick-and-place/worker';

it('terminates a placement Worker on cancel and ignores its late result', async () => {
  const controller = new AbortController();
  const worker: Pick<
    Worker,
    'onmessage' | 'onmessageerror' | 'onerror' | 'postMessage' | 'terminate'
  > = {
    onmessage: null,
    onmessageerror: null,
    onerror: null,
    postMessage: vi.fn(),
    terminate: vi.fn(),
  };
  const bytes = new ArrayBuffer(8);
  const input = { bytes, name: 'board.xlsx', text: '', required: true };
  const job = parseCentroidsInWorker(input, controller.signal, () => worker);
  const receive = worker.onmessage;
  expect(worker.postMessage).toHaveBeenCalledWith(input, [bytes]);
  expect(receive).toBeTypeOf('function');
  const cancelled = expect(job).rejects.toMatchObject({ name: 'AbortError' });
  controller.abort();
  receive?.call(worker as Worker, new MessageEvent('message', { data: { result: null } }));
  await cancelled;
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  expect(worker.onmessage).toBeNull();
});

describe('centroid formats', () => {
  it.each([
    'Placement ID',
    'placement_id',
    'Placement Identifier',
    'Placement Designator',
    'Placement Reference',
  ])('uses %s as the designator heading', (heading) => {
    expect(parseCentroidText(`${heading},X,Y\nU1,2,3`, 'board.csv')?.points[0]?.designator).toBe(
      'U1',
    );
  });

  it('prefers RefDes when a separate placement ID is present', () => {
    const placement = parseCentroidText('Placement ID,RefDes,X,Y\n100,U1,2,3', 'board.csv');
    expect(placement?.points[0]?.designator).toBe('U1');
  });

  it('finds reordered CSV headers and prefers centroid coordinates over reference coordinates', () => {
    const result = parseCentroidText(
      'Board file\r\nRotation,Ref X,Designator,Mid Y (mm),Mid X (mm),Description,Ref Y\r\n-90,99,"R1",2mm,-1.25,"resistor, ""precision""",99\r\ninvalid,4,R2,2,5,something,99',
      'board.csv',
    );
    expect(result).toMatchObject({
      points: [{ designator: 'R1', position: { x: -1.25, y: 2 }, angle: 270 }],
      rejected: 1,
    });
    expect(result?.points[0]?.fields).toContainEqual({
      label: 'Description',
      value: 'resistor, "precision"',
    });
  });

  it.each([
    ['board.tsv', 'Reference\tX\tY\tAngle\nU1\t-2\t3.125\t90deg'],
    ['board.csv', 'RefDes;Center X;Center Y;Orientation\nU1;-2;3,125;90'],
    [
      'board.pos',
      '# Unit = mm\n# Ref Val Package PosX PosY Rot Side\nU1 "IC A" QFN -2 3.125 90 top',
    ],
    ['board.mnt', 'U1 -2 3.125 90 top'],
    ['board.pnp', 'U1,-2,3.125,top,90'],
  ])('reads %s with or without a header', (name, source) => {
    expect(parseCentroidText(source, name)?.points[0]).toMatchObject({
      designator: 'U1',
      position: { x: -2, y: 3.125 },
      angle: 90,
    });
  });

  it('allows missing rotation and preserves Gerber TXT routing', () => {
    expect(parseCentroidText('C3\t1\t-2', 'centroid.txt')?.points[0]?.angle).toBeNull();
    expect(parseCentroidText('%FSLAX46Y46*%\nM02*', 'board.txt')).toBeNull();
  });

  it.each([
    ['in', 'board.csv', 'Ref,X (inches),Y\nR1,1,0.5\nU1,3,2'],
    ['mil', 'board.pos', '# Unit = thou\nR1 1000 500\nU1 3000 2000'],
    ['mil', 'board.csv', 'Ref,X,Y\nR1,1000mils,500\nU1,3000,2000mil'],
    ['mm', 'board.csv', 'Ref,X,Y\nR1,25.4mm,12.7\nU1,76.2,50.8mm'],
    ['um', 'board.csv', 'Ref,X (µm),Y (um)\nR1,25400,12700\nU1,76200,50800'],
    ['um', 'board.pos', '# Unit = microns\nR1 25400 12700\nU1 76200 50800'],
    ['um', 'board.csv', 'Ref,X,Y\nR1,25400μm,12700\nU1,76200,50800 micrometres'],
  ] as const)('normalises declared %s to millimetres from %s', (unit, name, source) => {
    const parsed = parseCentroidText(source, name);
    expect(parsed?.unit).toBe(unit);
    expect(parsed?.points).toHaveLength(2);
    expect(parsed?.points[0]?.position.x).toBeCloseTo(25.4, 10);
    expect(parsed?.points[0]?.position.y).toBeCloseTo(12.7, 10);
    expect(parsed?.points[1]?.position.x).toBeCloseTo(76.2, 10);
    expect(parsed?.points[1]?.position.y).toBeCloseTo(50.8, 10);
  });

  it('checks the range in millimetres after conversion', () => {
    const parsed = parseCentroidText(
      'Ref,X (mil),Y (mil)\nU1,2000000,-2000000\nU2,100000000,2',
      'board.csv',
    );
    expect(parsed).toMatchObject({ rejected: 1, points: [{ position: { x: 50800, y: -50800 } }] });
    expect(convertCentroidUnits(parsed?.points ?? [], 'in')).toBeNull();
  });

  it('reports physical source lines and field values after blank and multiline rows', () => {
    const source = 'Notes\r\n\r\nRef,X,Y,Rotation,Value\r\nU1,nope,3,?hot,"one\r\ntwo"\r\n,2,,90';
    expect(() => parseCentroidText(source, 'board.csv')).toThrow(
      /Header at line 3\.[\s\S]*Line 4: X "nope"[\s\S]*rotation "\?hot"[\s\S]*Line 6: Designator is empty[\s\S]*Y \(empty\)/,
    );
  });

  it('diagnoses quote errors and missing columns in recognised TXT drops', () => {
    expect(() => parseCentroidText('Ref,X,Y\nU1,2,"3\n4', 'board.txt')).toThrow(
      'Comma: Header recognised at line 1. Line 2, field 3: unclosed quoted field.',
    );
    expect(() => parseCentroidText('Ref;PosX;Package\nU1;2;QFN', 'board.txt')).toThrow(
      'Semicolon: Line 1 fields: "Ref", "PosX", "Package". Missing recognised columns: Y.',
    );
  });

  it('reads the first tab in workbook order using actual, possibly sparse cell coordinates', async () => {
    const bytes = Uint8Array.from(readFileSync('tests/fixtures/pick-and-place/first-tab.xlsx'));
    const parsed = await readCentroidFile({
      name: 'board.xlsx',
      size: bytes.length,
      arrayBuffer: async () => bytes.buffer,
      text: async () => '',
    });
    expect(parsed?.points).toMatchObject([
      { designator: 'R1', position: { x: 2, y: 3 }, angle: 30 },
      { designator: 'R2', position: { x: 4, y: 3 }, angle: 0 },
    ]);
    expect(parsed?.points[0]?.fields).toContainEqual({ label: 'Package', value: '0603' });
  });

  it('names the rejected worksheet and preserves its row numbers in the report', async () => {
    // Alter a copy in memory so the approved workbook fixture stays intact.
    const parts = unzipSync(readFileSync('tests/fixtures/pick-and-place/first-tab.xlsx'));
    const sheet = 'xl/worksheets/sheet2.xml';
    parts[sheet] = strToU8(
      strFromU8(parts[sheet] ?? new Uint8Array())
        .replace(/<row r="4">.*?<\/row>/, '')
        .replace('<row r="3">', '<row r="17">')
        .replace(/r="([A-G])3"/g, (_match, column) => `r="${column}17"`)
        .replace(
          '<c r="F17" t="n"><v>2</v></c>',
          '<c r="F17" t="inlineStr"><is><t>bad</t></is></c>',
        ),
    );
    const bytes = Uint8Array.from(zipSync(parts));
    await expect(
      readCentroidFile({
        name: 'board.xlsx',
        size: bytes.length,
        arrayBuffer: async () => bytes.buffer,
        text: async () => '',
      }),
    ).rejects.toThrow(/First worksheet "Centroids"[\s\S]*Worksheet row 17: X "bad" is invalid/);
  });

  it('rejects a repeated worksheet cell instead of replacing its value', async () => {
    const parts = unzipSync(readFileSync('tests/fixtures/pick-and-place/first-tab.xlsx'));
    const sheet = 'xl/worksheets/sheet2.xml';
    parts[sheet] = strToU8(
      strFromU8(parts[sheet] ?? new Uint8Array()).replace(
        '<c r="F3" t="n"><v>2</v></c>',
        '<c r="F3" t="n"><v>2</v></c><c r="F3" t="n"><v>4</v></c>',
      ),
    );
    const bytes = Uint8Array.from(zipSync(parts));
    await expect(
      readCentroidFile({
        name: 'board.xlsx',
        size: bytes.length,
        arrayBuffer: async () => bytes.buffer,
        text: async () => '',
      }),
    ).rejects.toThrow('Duplicate worksheet cell F3 in row 3.');
  });
});

describe('centroid unit suggestions', () => {
  const board = { min: { x: 0, y: 0 }, max: { x: 100, y: 60 } };

  it.each([
    ['in', 'R1,1,0.5\nU1,3,2'],
    ['mil', 'R1,1000,500\nU1,3000,2000'],
    ['um', 'R1,25400,12700\nU1,76200,50800'],
  ] as const)(
    'recognises an unlabelled %s span and preserves heading and metadata',
    (unit, rows) => {
      // Raw positions and expected world millimetres are independently checked in CENTROID-UNITS.md.
      const source = `Ref,X,Y,Rotation,Side\n${rows.replace('\n', ',90,Top\n')},180,Bottom`;
      const parsed = parseCentroidText(source, 'board.csv');
      expect(parsed?.unit).toBeNull();
      const points = parsed?.points ?? [];
      expect(suggestCentroidUnit(centroidBounds(points), board)).toBe(unit);
      const converted = convertCentroidUnits(points, unit);
      expect(converted?.[0]?.position.x).toBeCloseTo(25.4, 10);
      expect(converted?.[1]?.position.y).toBeCloseTo(50.8, 10);
      expect(converted?.[0]?.angle).toBe(90);
      expect(converted?.[1]?.fields).toEqual([{ label: 'Side', value: 'Bottom' }]);
    },
  );

  it.each([
    'R1,25.4,12.7\nU1,76.2,50.8',
    'R1,225.4,212.7\nU1,276.2,250.8',
    'R1,50,30\nU1,52,31.5',
    'R1,1000,500',
  ])('leaves ambiguous or metric placement bounds alone (%s)', (source) => {
    const points = parseCentroidText(source, 'board.csv')?.points ?? [];
    expect(suggestCentroidUnit(centroidBounds(points), board)).toBeNull();
    expect(suggestCentroidUnit(centroidBounds(points), null)).toBeNull();
  });

  it('suggests millimetres when a metric file has been labelled as inches', () => {
    const parsed = parseCentroidText('Ref,X (in),Y (in)\nR1,25.4,12.7\nU1,76.2,50.8', 'board.csv');
    const points = parsed?.points ?? [];
    expect(suggestCentroidUnit(centroidBounds(points), board, 'in')).toBe('mm');
    const corrected = convertCentroidUnits(points, 'mm', 'in');
    expect(corrected?.[0]?.position.x).toBeCloseTo(25.4, 10);
    expect(corrected?.[1]?.position.y).toBeCloseTo(50.8, 10);
    expect(convertCentroidUnits(points, 'in', 'in')).toBe(points);
  });
});

describe('centroid geometry', () => {
  it('frames maps using visible material and guide-only layers', () => {
    const geometry = resolveShapes([{ kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 }]);
    const guides = {
      ...geometry,
      contours: [],
      boundsMm: null,
      previewHairlines: [{ start: { x: 3, y: -4 }, end: { x: 2, y: 5 } }],
    };
    const distant = resolveShapes([{ kind: 'circle', centre: { x: 200, y: 0 }, radius: 1 }]);
    expect(
      mapArtworkBounds([
        { geometry, visible: true, opacity: 1 },
        { geometry: guides, visible: true, opacity: 1 },
        { geometry: distant, visible: false, opacity: 1 },
        { geometry: distant, visible: true, opacity: 0 },
      ]),
    ).toEqual({ min: { x: -1, y: -4 }, max: { x: 3, y: 5 } });
  });

  it('chooses a longer clear leader over the closest gutter route through another pad', () => {
    // Independent projection and crossing expectations are documented in CENTROID-MAP-ROUTING.md.
    const artwork = resolveShapes([
      { kind: 'rectangle', centre: { x: -3.5, y: 0 }, width: 1, height: 2 },
      { kind: 'circle', centre: { x: -2, y: 0 }, radius: 0.3 },
    ]);
    const layer = { visible: true, opacity: 1, geometry: artwork };
    const obstacles = mapRouteObstacles([layer]);
    const target = { x: -2, y: 0 };
    expect(routeArtworkCrossings(obstacles, [target, { x: -6.2, y: 0 }], 0.2)).toBe(1);
    expect(routeArtworkCrossings(obstacles, [target, { x: 6.2, y: 0 }], 0.2)).toBe(0);
    expect(mapRouteObstacles([{ ...layer, visible: false }])).toBeNull();
    const { callouts } = layoutCentroidMap(
      new Map([[{ designator: 'C2', position: target, angle: null, fields: [] }, 'selected']]),
      { min: { x: -5, y: -7 }, max: { x: 5, y: 7 } },
      { centre: { x: 0, y: 0 }, pixelsPerMm: 10 },
      { width: 400, height: 200 },
      obstacles,
    );
    expect(callouts[0]?.leader[1]).toEqual({ x: 262, y: 100 });
    expect(callouts[0]?.leader[0].x).toBeCloseTo(187.568338748);
    expect(callouts[0]?.leader[0].y).toBeCloseTo(100);
    expect(callouts[0]?.arrow[0]).toEqual({ x: 180, y: 100 });
    expect(
      leadersCross(
        [
          { x: 0, y: 0 },
          { x: 4, y: 4 },
        ],
        [
          { x: 0, y: 4 },
          { x: 4, y: 0 },
        ],
      ),
    ).toBe(true);
    expect(
      leadersCross(
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
        [
          { x: 3, y: 0 },
          { x: 4, y: 0 },
        ],
      ),
    ).toBe(false);
  });

  it('routes above and below the board, switching to the sides when artwork blocks those paths', () => {
    // CENTROID-MAP-PERIMETER.md records the independent projection, distances and pad intervals.
    const points = parseCentroidText('R1,0,3\nR2,0,-3', 'board.csv')?.points ?? [];
    const highlights = new Map(points.map((point) => [point, 'selected' as const]));
    const bounds = { min: { x: -5, y: -4 }, max: { x: 5, y: 4 } };
    const camera = { centre: { x: 0, y: 0 }, pixelsPerMm: 10 };
    const viewport = { width: 400, height: 200 };
    const { callouts, omitted } = layoutCentroidMap(highlights, bounds, camera, viewport);
    expect(omitted).toBe(0);
    expect(
      callouts.map(({ leader, arrow, labelPosition, labelAlign }) => ({
        tip: arrow[0],
        landing: leader.slice(1),
        labelPosition,
        labelAlign,
      })),
    ).toEqual([
      {
        tip: { x: 200, y: 70 },
        landing: [
          { x: 200, y: 48 },
          { x: 200, y: 36 },
        ],
        labelPosition: { x: 200, y: 27 },
        labelAlign: 'center',
      },
      {
        tip: { x: 200, y: 130 },
        landing: [
          { x: 200, y: 152 },
          { x: 200, y: 164 },
        ],
        labelPosition: { x: 200, y: 173 },
        labelAlign: 'center',
      },
    ]);

    const geometry = resolveShapes([
      { kind: 'rectangle', centre: { x: 0, y: 3.7 }, width: 2, height: 0.6 },
      { kind: 'rectangle', centre: { x: 0, y: -3.7 }, width: 2, height: 0.6 },
    ]);
    const obstacles = mapRouteObstacles([{ visible: true, opacity: 1, geometry }]);
    const rerouted = layoutCentroidMap(highlights, bounds, camera, viewport, obstacles).callouts;
    expect(rerouted).toHaveLength(2);
    for (const { leader, labelAlign } of rerouted) {
      expect(labelAlign).not.toBe('center');
      expect(leader[1].y).toBe(leader[2].y);
    }
  });

  it('aligns unobstructed straight leaders with their pads between fixed columns', () => {
    // CENTROID-MAP-ALIGNED.md gives the independently projected 29-unit lower bound.
    const points = parseCentroidText('C1,-62,35\nC2,50,35', 'board.csv')?.points ?? [];
    const geometry = resolveShapes(
      points.map((point) => ({ kind: 'circle', centre: point.position, radius: 0.5 })),
    );
    const { callouts } = layoutCentroidMap(
      new Map(points.map((p) => [p, 'selected' as const])),
      { min: { x: -180, y: -40 }, max: { x: 180, y: 40 } },
      { centre: { x: 0, y: 0 }, pixelsPerMm: 1 },
      { width: 600, height: 300 },
      mapRouteObstacles([{ geometry, visible: true, opacity: 1 }]),
    );
    expect(callouts.map(({ arrow, leader }) => [arrow[0], leader[1], leader[2]])).toEqual(
      [238, 350].map((x) => [
        { x, y: 115 },
        { x, y: 98 },
        { x, y: 86 },
      ]),
    );
  });

  it('detours around a pad when the only straight landing is blocked', () => {
    // The padded screen rectangle and clear witness are derived in CENTROID-MAP-DETOUR.md.
    const geometry = resolveShapes([
      { kind: 'rectangle', centre: { x: 0, y: 26 }, width: 16, height: 12 },
    ]);
    const args = [
      new Map([
        [
          { designator: 'C5', position: { x: 0, y: 0 }, angle: null, fields: [] },
          'selected' as const,
        ],
      ]),
      { min: { x: -60, y: -120 }, max: { x: 60, y: 40 } },
      { centre: { x: 0, y: 0 }, pixelsPerMm: 1 },
      { width: 120, height: 200 },
      mapRouteObstacles([{ geometry, visible: true, opacity: 1 }]),
    ] as const;
    const bounds = { min: { x: 50, y: 66 }, max: { x: 70, y: 82 } };
    for (const layout of ['straight', 'obstacle-aware'] as const) {
      const { callouts, omitted } = layoutCentroidMap(...args, undefined, layout);
      const callout = callouts[0];
      if (!callout) throw new Error('Missing leader');
      expect(omitted).toBe(0);
      expect(callout.arrow[0]).toEqual({ x: 60, y: 100 });
      const path = [callout.arrow[0], ...callout.leader.slice(1)];
      expect(path).toHaveLength(3);
      expect(path.at(-1)).toEqual({ x: 60, y: 36 });
      expect(
        leaderCrossesBounds([callout.arrow[0], callout.leader[1]], bounds) ||
          leaderCrossesBounds([callout.leader[1], callout.leader[2]], bounds),
      ).toBe(layout === 'straight');
    }
  });

  it('swaps occupied slots to clear a crossing left by the first routing pass', () => {
    // CENTROID-MAP-SWAPS.md independently verifies the forced crossing and the clear assignment.
    const points = parseCentroidText('R11,0,30\nR13,80,20\nR12,96,12', 'board.csv')?.points ?? [];
    const { callouts, omitted } = layoutCentroidMap(
      new Map(points.map((point) => [point, 'selected' as const])),
      { min: { x: -128, y: -120 }, max: { x: 128, y: 40 } },
      { centre: { x: 0, y: 0 }, pixelsPerMm: 1 },
      { width: 256, height: 200 },
      undefined,
      undefined,
      'straight',
    );
    expect(omitted).toBe(0);
    expect(callouts.map(({ label, arrow, leader }) => [label, arrow[0], leader[1]])).toEqual([
      ['R11', { x: 128, y: 70 }, { x: 48, y: 48 }],
      ['R13', { x: 208, y: 80 }, { x: 208, y: 48 }],
      ['R12', { x: 224, y: 88 }, { x: 128, y: 48 }],
    ]);
  });

  it('keeps leaders near panned artwork and uses the nearest spare rows for overflow', () => {
    // CENTROID-MAP-COMPACT.md verifies that the clear detour is far outside the board's span.
    const bounds = { min: { x: -215, y: -280 }, max: { x: -195, y: -250 } };
    const camera = { centre: { x: 0, y: 0 }, pixelsPerMm: 1 };
    const viewport = { width: 400, height: 640 };
    const position = { x: -200, y: -265 };
    const geometry = resolveShapes([
      { kind: 'rectangle', centre: { x: -196, y: -265 }, width: 0.2, height: 30 },
    ]);
    const obstacles = mapRouteObstacles([{ visible: true, opacity: 1, geometry }]);
    const highlights = new Map(
      Array.from(
        { length: 8 },
        (_, index) =>
          [{ designator: `R${index + 1}`, position, angle: null, fields: [] }, 'selected'] as const,
      ),
    );
    const { callouts, omitted } = layoutCentroidMap(
      highlights,
      bounds,
      camera,
      viewport,
      obstacles,
    );
    expect(omitted).toBe(0);
    expect(callouts[0]?.leader[2]).toEqual({ x: 29, y: 592 });
    expect(callouts.map(({ leader }) => leader[2].y)).toEqual([
      592, 575, 609, 558, 541, 524, 507, 490,
    ]);
  });

  it('exports centred SVG and PDF text with vertical landings above and below a wide map', async () => {
    const points =
      parseCentroidText('Ref,X,Y\nL,-50,0\nR,50,0\nTOP,0,1\nBOTTOM,0,-1', 'board.csv')?.points ??
      [];
    const svg = exportCentroidMapSvg([], points, 'Placement', 'top');
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const labels = Array.from(document.querySelectorAll('text'));
    for (const label of ['TOP', 'BOTTOM']) {
      const text = labels.find(({ textContent }) => textContent === label);
      const path = text?.parentElement?.querySelector('polyline')?.getAttribute('points');
      const [, elbow, end] = path?.split(' ') ?? [];
      const [elbowX, elbowY] = elbow?.split(',').map(Number) ?? [];
      const [endX, endY] = end?.split(',').map(Number) ?? [];
      expect(text?.getAttribute('text-anchor')).toBe('middle');
      expect(Number(text?.getAttribute('x'))).toBe(endX);
      expect(elbowX).toBe(endX);
      expect((endY ?? NaN) - (elbowY ?? NaN)).toBe(label === 'TOP' ? -12 : 12);
    }

    const pdf = await PDFDocument.load(await exportCentroidMapPdf([], points, 'Placement', 'top'));
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const streams = pdf.getPage(0).node.Contents();
    if (!(streams instanceof PDFArray)) throw new Error('Expected vector page streams');
    const commands = streams
      .asArray()
      .map((item) => {
        const stream = pdf.context.lookup(item);
        if (!(stream instanceof PDFRawStream)) throw new Error('Expected a raw PDF content stream');
        return new TextDecoder().decode(decodePDFRawStream(stream).decode());
      })
      .join('\n');
    for (const [label, encoded] of [
      ['TOP', '544F50'],
      ['BOTTOM', '424F54544F4D'],
    ] as const) {
      const callout = commands.split(/^ET$/m).find((chunk) => chunk.includes(`<${encoded}> Tj`));
      const segments = [...(callout ?? '').matchAll(/^([\d.]+) ([\d.]+) l$/gm)];
      // The two landing coordinates precede the arrowhead's two wing coordinates.
      const [, elbowX, elbowY] = segments.at(-4) ?? [];
      const [, endX, endY] = segments.at(-3) ?? [];
      const textX = Number(callout?.match(/^1 0 0 1 ([\d.]+) [\d.]+ Tm$/m)?.[1]);
      expect(Number(elbowX)).toBeCloseTo(Number(endX));
      expect(Number(endY) - Number(elbowY)).toBeCloseTo(label === 'TOP' ? 12 : -12);
      expect(textX + font.widthOfTextAtSize(label, 10) / 2).toBeCloseTo(Number(endX));
    }
  });

  it('keeps all map callouts as safe SVG text and arrows even beyond the preview capacity', () => {
    const points = Array.from({ length: 90 }, (_, index) => ({
      designator: index === 0 ? 'C<&1' : `R${index}`,
      position: { x: index % 2, y: index },
      angle: null,
      fields: [],
    }));
    const svg = exportCentroidMapSvg([], points, 'Placement <assembly>', 'top');
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(document.querySelector('parsererror')).toBeNull();
    expect(document.querySelector('title')?.textContent).toBe(
      'Placement <assembly> — top centroid map',
    );
    expect(document.querySelectorAll('text')).toHaveLength(points.length);
    expect(document.querySelectorAll('polygon')).toHaveLength(points.length);
    expect(document.querySelector('rect')?.getAttribute('fill')).toBe('#fff');
    expect(document.querySelector('polygon')?.closest('[fill]')?.getAttribute('fill')).toBe('none');
    expect(
      Array.from(document.querySelectorAll('text'), ({ textContent }) => textContent),
    ).toContain('C<&1');
    expect(Number(document.documentElement.getAttribute('height'))).toBeGreaterThan(640);
    const shaft = document.querySelector('polyline')?.getAttribute('points')?.split(' ')[0];
    const [tip, left, right] =
      document.querySelector('polygon')?.getAttribute('points')?.split(' ') ?? [];
    expect(shaft).toBeDefined();
    expect(shaft).not.toBe(tip);
    const [x, y] = shaft?.split(',').map(Number) ?? [];
    const [lx = NaN, ly = NaN] = left?.split(',').map(Number) ?? [];
    const [rx = NaN, ry = NaN] = right?.split(',').map(Number) ?? [];
    expect(x).toBeCloseTo((lx + rx) / 2);
    expect(y).toBeCloseTo((ly + ry) / 2);
  });

  it('paginates printable maps on landscape A4 with outlined leaders and selectable text', async () => {
    const points = Array.from({ length: 90 }, (_, index) => ({
      designator: `R${index + 1}`,
      position: { x: index % 2, y: index },
      angle: null,
      fields: [],
    }));
    const pdf = await PDFDocument.load(await exportCentroidMapPdf([], points, 'Placement', 'top'));
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getTitle()).toBe('Placement — top centroid map');
    const commands = pdf
      .getPages()
      .map((page) => {
        const { width, height } = page.getSize();
        expect((width * 25.4) / 72).toBeCloseTo(297);
        expect((height * 25.4) / 72).toBeCloseTo(210);
        const streams = page.node.Contents();
        if (!(streams instanceof PDFArray)) throw new Error('Expected vector page streams');
        return streams
          .asArray()
          .map((item) => {
            const stream = pdf.context.lookup(item);
            if (!(stream instanceof PDFRawStream))
              throw new Error('Expected a raw PDF content stream');
            return new TextDecoder().decode(decodePDFRawStream(stream).decode());
          })
          .join('\n');
      })
      .join('\n');
    expect(commands).toContain('<5231> Tj');
    expect(commands).toContain('<523930> Tj');
    expect(commands.match(/^h\r?\nS$/gm)).toHaveLength(points.length);
    expect(commands).not.toMatch(/^(?:f\*?|B\*?)$/m);
  });

  it('places leader labels outside board extents and points arrowheads at the centroids', () => {
    // At 10 px/mm the 10 mm-wide board spans x=150 to x=250 on a 400 px canvas.
    const points = parseCentroidText('R1,-2,0\nR2,2,0', 'board.csv')?.points ?? [];
    const context = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
    };
    const viewport = { width: 400, height: 200 };
    const layout = layoutCentroidMap(
      new Map(points.map((point) => [point, 'selected'])),
      { min: { x: -5, y: -4 }, max: { x: 5, y: 4 } },
      { centre: { x: 0, y: 0 }, pixelsPerMm: 10 },
      viewport,
    );
    drawCentroidMap(context as unknown as CanvasRenderingContext2D, layout, viewport);
    expect(context.fillText.mock.calls.map(([label, x, y]) => [label, x, y])).toEqual([
      ['R1', 122, 100],
      ['R2', 278, 100],
    ]);
    expect(context.moveTo).toHaveBeenNthCalledWith(
      1,
      expect.closeTo(172.431661252),
      expect.closeTo(100),
    );
    expect(context.moveTo).toHaveBeenNthCalledWith(2, 180, 100);
    expect(context.moveTo).toHaveBeenNthCalledWith(
      3,
      expect.closeTo(227.568338748),
      expect.closeTo(100),
    );
    expect(context.moveTo).toHaveBeenNthCalledWith(4, 220, 100);
    expect(context.lineTo).toHaveBeenNthCalledWith(1, 138, 100);
    expect(context.lineTo).toHaveBeenNthCalledWith(2, 126, 100);
  });

  it('encloses the highlighted label in a screen-space circle and paints it only once', () => {
    const point = { designator: 'LONG_REF_123', position: { x: 0, y: 0 }, angle: 90, fields: [] };
    const context = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      measureText: vi.fn(() => ({
        width: 74,
        actualBoundingBoxLeft: 38,
        actualBoundingBoxAscent: 7,
      })),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      textAlign: '',
      textBaseline: '',
    };
    const canvas = context as unknown as CanvasRenderingContext2D;
    const camera = { centre: { x: 0, y: 0 }, pixelsPerMm: 20 };
    const viewport = { width: 200, height: 200 };
    const highlights = new Map([[point, 'selected' as const]]);
    drawCentroids(
      canvas,
      [{ id: 'file', name: 'board.csv', visible: true, points: [point] }],
      camera,
      viewport,
      { showAngles: true, highlights },
    );
    drawLocatedCentroids(canvas, highlights, camera, viewport);
    expect(context.arc).toHaveBeenCalledTimes(1);
    const [x, y, radius] = context.arc.mock.calls[0] ?? [];
    expect([x, y]).toEqual([100, 100]);
    expect(radius).toBeGreaterThan(Math.hypot(38, 7) + 3);
    expect(context.fillText).toHaveBeenCalledExactlyOnceWith('LONG_REF_123', 100, 100);
    expect(context.textAlign).toBe('center');
    expect(context.textBaseline).toBe('middle');
  });

  it('centres designators without drawing markers or rotation arrows in text-only mode', () => {
    const points = parseCentroidText('R1,0,0,90', 'board.csv')?.points ?? [];
    const context = {
      save: vi.fn(),
      restore: vi.fn(),
      arc: vi.fn(),
      lineTo: vi.fn(),
      fillText: vi.fn(),
      textAlign: '',
      textBaseline: '',
    };
    drawCentroids(
      context as unknown as CanvasRenderingContext2D,
      [{ id: 'centroids', name: 'board.csv', visible: true, points }],
      { centre: { x: 0, y: 0 }, pixelsPerMm: 20 },
      { width: 200, height: 200 },
      { showAngles: true, designatorsOnly: true },
    );
    expect(context.fillText).toHaveBeenCalledWith('R1', 100, 100);
    expect(context.textAlign).toBe('center');
    expect(context.textBaseline).toBe('middle');
    expect(context.arc).not.toHaveBeenCalled();
    expect(context.lineTo).not.toHaveBeenCalled();
  });

  it('draws zero to the right and positive 90 degrees upwards in screen coordinates', () => {
    const points = parseCentroidText('R1,0,0,0\nR2,0,0,90', 'board.csv')?.points ?? [];
    const context = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
    };
    const draw = (arrows: boolean) =>
      drawCentroids(
        context as unknown as CanvasRenderingContext2D,
        [{ id: 'centroids', name: 'board.csv', visible: true, points }],
        { centre: { x: 0, y: 0 }, pixelsPerMm: 20 },
        { width: 200, height: 200 },
        { showAngles: arrows },
      );
    draw(false);
    expect(context.lineTo).not.toHaveBeenCalled();
    draw(true);
    expect(context.lineTo).toHaveBeenNthCalledWith(1, 116, 100);
    expect(context.lineTo).toHaveBeenNthCalledWith(4, 100, 84);
  });

  it('moves, rotates and mirrors the complete set including headings', () => {
    // Independent vector and angle expectations are recorded in docs/reference-fixtures/PICK-AND-PLACE.md.
    const source = parseCentroidText('R1,2,3,30\nR2,4,3,0', 'board.csv')?.points ?? [];
    const destination = { x: 10, y: 20 };
    const moved = transformCentroids(source, { angle: 0, origin: { x: 2, y: 3 }, destination });
    expect(moved[1]?.position).toEqual({ x: 12, y: 20 });
    const rotated = transformCentroids(moved, {
      angle: Math.PI / 2,
      origin: destination,
      destination,
    });
    expect(rotated[1]?.position).toEqual({ x: 10, y: 22 });
    expect(rotated.map(({ angle }) => angle)).toEqual([120, 90]);
    const mirrored = transformCentroids(rotated, centroidMirror(destination, { x: 11, y: 21 }));
    expect(mirrored[1]?.position.x).toBeCloseTo(12);
    expect(mirrored[1]?.position.y).toBeCloseTo(20);
    expect(mirrored.map(({ angle }) => angle)).toEqual([330, 0]);
  });

  it('selects contacting material, excludes corner misses and respects holes', () => {
    const geometry: GeometryDocument = {
      contours: [
        {
          kind: 'path',
          vertices: [
            [2, -1, 0],
            [4, -1, 0],
            [4, 1, 0],
            [2, 1, 0],
          ],
          depth: 0,
        },
        { kind: 'circle', centre: { x: 10, y: 0 }, radius: 2, depth: 0 },
        { kind: 'circle', centre: { x: 10, y: 0 }, radius: 1, depth: 1 },
      ],
      contourParents: [null, null, 1],
      shapes: [],
      areaMm2: 4 + 3 * Math.PI,
      holes: 1,
      components: 2,
      toleranceMm: 0,
      approximated: false,
      boundsMm: { min: { x: 2, y: -2 }, max: { x: 12, y: 2 } },
    };
    const items = selectionItems(geometry);
    const index = new SelectionIndex(items);
    const hit = (x: number, y: number, radius: number) =>
      centroidSelection([index], [{ x, y }], radius)[0]?.items.map(({ id }) => id);
    expect(hit(0, 0, 2)).toEqual([items[0]?.id]);
    expect(hit(0, 2.9, 2)).toEqual([]);
    expect(hit(10, 0, 0.9)).toEqual([]);
    expect(hit(10, 0, 1)).toEqual([items[1]?.id]);
  });

  it('retains per-placement hits, flags shared pads and classifies rotated group shapes', () => {
    // Centres and expected contacts come from the independent CENTROID-GROUPS reference.
    const centres = [
      [-0.5, 0],
      [0.5, 0],
      [4, -0.5],
      [4, 0.5],
      [7.5, 0],
      [8.5, 0],
      [8, 0.5],
      [11.4, 0],
      [12.6, 0],
    ];
    const contours = centres.map(([x = 0, y = 0]) => ({
      kind: 'circle' as const,
      centre: { x, y },
      radius: 0.1,
      depth: 0,
    }));
    const geometry: GeometryDocument = {
      contours,
      contourParents: contours.map(() => null),
      shapes: [],
      areaMm2: contours.length * Math.PI * 0.1 ** 2,
      holes: 0,
      components: contours.length,
      toleranceMm: 0,
      approximated: false,
      boundsMm: { min: { x: -0.6, y: -0.6 }, max: { x: 12.7, y: 0.6 } },
    };
    const index = new SelectionIndex(selectionItems(geometry));
    const [hits] = centroidSelection(
      [index],
      [0, 4, 8, 12, 0.26, 20].map((x) => ({ x, y: 0 })),
      0.65,
    );
    if (!hits) throw new Error('Expected one layer of hits.');
    expect(hits.items).toHaveLength(9);
    expect(hits.groups.map((group) => group.length)).toEqual([2, 2, 3, 2, 1, 0]);
    expect([...hits.shared]).toEqual([hits.groups[4]?.[0]?.id]);
    expect(countCentroidGroupShapes(hits.groups.slice(0, 3), 0.01)).toBe(2);
    expect(countCentroidGroupShapes(hits.groups.slice(0, 4), 0.01)).toBe(3);
    const [disjoint] = centroidSelection(
      [index],
      [
        { x: 4, y: -0.6 },
        { x: 4, y: 0.6 },
      ],
      0.65,
    );
    expect(disjoint?.groups.map((group) => group.length)).toEqual([1, 1]);
    expect(disjoint?.shared.size).toBe(0);
  });
});
