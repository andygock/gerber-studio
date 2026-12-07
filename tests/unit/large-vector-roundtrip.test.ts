import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { exportDxfLayers } from '@gerber-studio/exporter-dxf';
import { exportSvgLayers } from '@gerber-studio/exporter-svg';
import type { Contour, GeometryDocument, Vertex } from '@gerber-studio/geometry';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validateSvgExport } from '../../apps/web/artwork/svg-wasm';
import { expandArchives } from '../../apps/web/import/archive';
import { importFiles, selectedFiles, withLayers } from '../../apps/web/import/board';
import { gerberOptions } from '../../apps/web/import/config';
import { defaultExportSettings } from '../../apps/web/preferences/settings';
import { decodeProject, encodeProject } from '../../apps/web/project/codec';
import { executeReplacementJob } from '../../apps/web/workers/replacement';
import { initialiseSvgWasm } from '../svg-wasm-setup';

const samples = new URL('../../samples/', import.meta.url);
const filenames = readdirSync(samples, { withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.art$/i.test(entry.name))
  .map(({ name }) => name)
  .sort();
const measure = process.env.GERBER_VECTOR_MEASURE === '1';

async function open(file: File) {
  const layers = await importFiles(await expandArchives(selectedFiles([file])), () => 'top-copper');
  expect(layers).toHaveLength(1);
  const [layer] = layers;
  if (!layer?.geometry || layer.state !== 'ready')
    throw new Error(
      layer?.diagnostics.map(({ message }) => message).join('\n') || 'Missing artwork',
    );
  return { ...layer, geometry: layer.geometry };
}

function circleAsSemicircles(contour: Contour): Contour {
  if (contour.kind !== 'circle') return contour;
  const { centre, radius, depth } = contour;
  const bulge = depth % 2 ? -1 : 1;
  return {
    kind: 'path',
    depth,
    vertices: [
      [centre.x + radius, centre.y, bulge],
      [centre.x - radius, centre.y, bulge],
    ],
  };
}

function boundaryDigest(contours: readonly Contour[]) {
  const edgeKey = (start: Vertex, end: Vertex) => {
    const [x, y, bulge] = start;
    const [endX, endY] = end;
    return JSON.stringify(
      x < endX || (x === endX && y < endY) ? [x, y, endX, endY, bulge] : [endX, endY, x, y, -bulge],
    );
  };
  // Compare exact edge coordinates and bulges, independent of start vertex, traversal and contour order.
  // The source may store disjoint islands as roots. Even/odd depth identifies the same material.
  const paths = contours.map((contour) => {
    const parity = contour.depth % 2;
    if (contour.kind === 'circle')
      return JSON.stringify([parity, contour.centre.x, contour.centre.y, contour.radius]);
    const { vertices } = contour;
    const edges = vertices.map((start, i) =>
      edgeKey(start, vertices[i + 1] ?? vertices[0] ?? start),
    );
    return JSON.stringify([parity, edges.sort()]);
  });
  return createHash('sha256').update(JSON.stringify(paths.sort())).digest('hex');
}

function expectSameMaterial(original: GeometryDocument, reopened: GeometryDocument) {
  expect(reopened.boundsMm).toEqual(original.boundsMm);
  expect(reopened.components).toBe(original.components);
  expect(reopened.holes).toBe(original.holes);
  expect(reopened.areaMm2).toBeCloseTo(original.areaMm2, 9);
}

function jsonNodes(value: unknown): number {
  return value && typeof value === 'object'
    ? 1 + Object.values(value).reduce((sum, child) => sum + jsonNodes(child), 0)
    : 1;
}

async function stage<T>(name: string, run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
}

beforeAll(initialiseSvgWasm);
if (!filenames.length) throw new Error('No .art files found in samples/.');

describe.each(filenames)('%s', (filename) => {
  let baseline: ReturnType<typeof open> | undefined;
  const openBaseline = () =>
    (baseline ??= stage('Gerber workspace import', () =>
      open(new File([readFileSync(new URL(encodeURIComponent(filename), samples))], filename)),
    ));
  afterAll(() => {
    baseline = undefined;
  });

  it.each(['outlines', 'filled'] as const)(
    'reopens the %s DXF as material',
    async (mode) => {
      const layer = await openBaseline();
      const text = await stage('DXF export', () => exportDxfLayers([layer], { mode }));
      const pattern = await stage('DXF read', () => {
        const read = executeReplacementJob({ kind: 'read', text });
        expect(read.units).toBe('mm');
        return read;
      });
      if (measure) {
        const coordinates = pattern.entities.reduce(
          (count, { tags }) => count + tags.filter(([code]) => code === 10).length,
          0,
        );
        console.info('DXF budget', filename, mode, {
          bytes: Buffer.byteLength(text),
          coordinates,
          ...(mode === 'filled' && { hatchVertices: coordinates - 1 }),
        });
      }
      const review = await stage('DXF material review', () =>
        executeReplacementJob({
          kind: 'simplifyDxf',
          pattern,
          units: 'mm',
          layers: pattern.layers,
          types: [...new Set(pattern.entities.map(({ type }) => type))],
          unique: false,
          review: true,
          materialMode: 'nested',
          mergeTouchingOuter: true,
        }),
      );
      if (!review.material)
        throw new Error(`DXF material review: ${review.materialIssue ?? 'Missing DXF material'}`);
      if (measure && review.text)
        console.info('DXF review budget', filename, mode, {
          bytes: Buffer.byteLength(review.text),
        });
      expect(
        review.review.every(({ role }) => role === 'material'),
        'DXF material review',
      ).toBe(true);
      const expected =
        mode === 'filled'
          ? layer.geometry.contours.map(circleAsSemicircles)
          : layer.geometry.contours;
      const material = review.material;
      await stage('DXF geometry comparison', () => {
        expectSameMaterial(layer.geometry, material);
        expect(boundaryDigest(material.contours)).toBe(boundaryDigest(expected));
      });
    },
    180_000,
  );

  it.each(['artwork', 'outlines'] as const)(
    'reopens the %s SVG at the board datum',
    async (mode) => {
      const layer = await openBaseline();
      const source = await stage('SVG export', () =>
        exportSvgLayers([layer], { mode, preserveBoard: true }),
      );
      if (measure) console.info('SVG budget', filename, mode, { bytes: Buffer.byteLength(source) });
      await stage('SVG export validation', () => validateSvgExport(source));
      const reopened = await stage('SVG workspace import', () =>
        open(new File([source], filename.replace(/\.art$/i, '.svg'))),
      );
      await stage('SVG geometry comparison', () => {
        expect(reopened.diagnostics.map(({ code }) => code)).not.toContain(
          'SVG_BOARD_METADATA_IGNORED',
        );
        expectSameMaterial(layer.geometry, reopened.geometry);
        expect(reopened.geometry.areaMm2).toBe(layer.geometry.areaMm2);
        expect(JSON.stringify(reopened.geometry.contours)).toBe(
          JSON.stringify(layer.geometry.contours),
        );
        expect(reopened.geometry.contourParents).toEqual(layer.geometry.contourParents);
      });
      if (mode === 'artwork') {
        await stage('SVG project save and reopen', async () => {
          if (measure)
            console.info('Project geometry budget', filename, {
              nodes: jsonNodes(reopened.geometry),
            });
          const project = await encodeProject({
            board: withLayers([reopened]),
            selected: reopened.id,
            interpretationOptions: gerberOptions,
            viewer: { camera: { centre: { x: 0, y: 0 }, pixelsPerMm: 1 }, pins: [] },
            settings: defaultExportSettings,
          });
          const [restored] = (await decodeProject(project)).board.layers;
          expect(restored?.source).toBe(source);
          expect(JSON.stringify(restored?.geometry)).toBe(JSON.stringify(reopened.geometry));
        });
      }
    },
    180_000,
  );
});
