import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { containsPoint, type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { freezeDrawings, replayDrawings } from '../../apps/web/artwork/drawing';
import { readDxf, resolveDxf } from '../../apps/web/artwork/dxf';
import { artworkSubset, replaceArtworkSubset } from '../../apps/web/artwork/geometry';
import { setGerberAnchor } from '../../apps/web/artwork/gerber-anchors';
import { replacementLayer, replayReplacements } from '../../apps/web/artwork/operations';
import {
  defaultAlignment,
  prepareReplacement,
  referenceInstance,
  transformGeometry,
} from '../../apps/web/artwork/replacement';
import {
  radiusInvertedHomePlateShape,
  radiusInvertedHomePlateThreeArcShape,
} from '../../apps/web/artwork/stencil-directional';
import { exportGerber } from '../../apps/web/export/gerber';
import { importFiles, withLayers } from '../../apps/web/import/board';
import { gerberOptions } from '../../apps/web/import/config';
import { extractZip } from '../../apps/web/import/zip';
import { dcodeTargets } from '../../apps/web/library/dcodes';
import {
  decodeProject,
  encodeProject,
  type ProjectSnapshot,
  projectLimits,
} from '../../apps/web/project/codec';
import { restorePins, serialisePins } from '../../apps/web/project/pins';
import { initialCamera } from '../../apps/web/viewer/camera';
import { inspectionLayers } from '../../apps/web/viewer/inspection';
import configuration from '../../gerber.config';

// Unchanged approved F004/A001 define holes, physical dimensions and mixed-unit alignment independently
// of this persistence implementation. Round trips must preserve those analytic contours without replay.
async function snapshot(): Promise<ProjectSnapshot> {
  let id = 0;
  const files = [
    'f004-clear-hole.gbr',
    'f005-layer-mm-rectangle.gbr',
    'f006-layer-inch-circle.gbr',
  ].map((name) => {
    const source = readFileSync(`tests/fixtures/gerber/${name}`, 'utf8');
    return { name, size: source.length, text: async () => source };
  });
  const layers = await importFiles(files, () => `layer-${++id}`);
  return {
    board: withLayers(layers),
    selected: 'layer-1',
    interpretationOptions: gerberOptions,
    viewer: { camera: { centre: { x: 12.7, y: -4.5 }, pixelsPerMm: 23.75 }, pins: [] },
    settings: {
      svgMode: 'outlines',
      svgUnits: 'in',
      dxfMode: 'filled',
      dxfUnits: 'mm',
      batchFormat: 'pdf',
      arrangement: 'grouped',
      pdf: {
        mode: 'artwork',
        pageSize: 'a4',
        orientation: 'landscape',
        scale: 'fit',
        marginMm: 5,
        strokeWidthMm: 0.05,
      },
    },
  };
}
async function modifyManifest(
  bytes: Uint8Array,
  change: (manifest: Record<string, unknown>, files: Record<string, Uint8Array>) => void,
) {
  const files = unzipSync(bytes);
  const manifest = JSON.parse(strFromU8(files['project.json'] as Uint8Array)) as Record<
    string,
    unknown
  >;
  change(manifest, files);
  files['project.json'] = strToU8(JSON.stringify(manifest));
  return zipSync(files, { level: 6 });
}
it('loads and runs all generated validators with string compilation disabled', () => {
  execFileSync(process.execPath, [
    '--disallow-code-generation-from-strings',
    '-e',
    "const {validManifest, validRecipe, validGeometry} = require('./packages/project/dist/generated/validators.cjs'); for (const validate of [validManifest, validRecipe, validGeometry]) if (validate({}) || !validate.errors?.length) throw Error('Expected validation errors');",
  ]);
});

describe('versioned compressed project persistence', () => {
  it('omits session load timings when saving', async () => {
    const original = await snapshot();
    expect(original.board.layers[0]?.loadTiming?.totalMs).toEqual(expect.any(Number));
    const reopened = await decodeProject(await encodeProject(original));
    expect(reopened.board.layers[0]).not.toHaveProperty('loadTiming');
  });

  it('round-trips source attribute names that are reserved as structural JSON keys', async () => {
    const source =
      '%FSLAX36Y36*%%MOMM*%%TFconstructor,file*%%TAprototype,aperture*%%ADD10C,1*%%TO__proto__,object*%D10*X0Y0D03*M02*';
    const original = await snapshot();
    const layers = await importFiles(
      [{ name: 'attributes.gbr', size: source.length, text: async () => source }],
      () => 'attributes',
    );
    expect(layers[0]?.state).toBe('ready');
    original.board = withLayers(layers);
    original.selected = 'attributes';
    const restored = (await decodeProject(await encodeProject(original))).board.layers[0];
    expect(Object.entries(restored?.attributes ?? {})).toEqual([['constructor', ['file']]]);
    expect(Object.entries(restored?.objectMetadata?.[0]?.apertureAttributes ?? {})).toEqual([
      ['prototype', ['aperture']],
    ]);
    expect(Object.entries(restored?.objectMetadata?.[0]?.objectAttributes ?? {})).toEqual([
      ['__proto__', ['object']],
    ]);
  });

  it('retains a custom Gerber reference in a saved project', async () => {
    const original = await snapshot();
    const layer = original.board.layers[0];
    if (!layer?.geometry) throw new Error('Missing pad geometry.');
    const point = { x: 4.25, y: 6.5 };
    const geometry = setGerberAnchor(layer.geometry, 0, point);
    original.board = withLayers([{ ...layer, geometry }, ...original.board.layers.slice(1)]);
    const reopened = await decodeProject(await encodeProject(original));
    const restored = reopened.board.layers[0]?.geometry;
    expect(restored?.gerberAnchors).toEqual([{ contour: 0, point, custom: true }]);
    expect(restored && exportGerber(restored)).toContain('X4250000Y6500000D03*');
  });

  it('persists original G75 offsets for strict native draw regeneration', async () => {
    const original = await snapshot();
    const layer = original.board.layers[0];
    const source =
      '%FSLAX36Y36*%%MOMM*%%ADD10C,0.01*%D10*G75*G03*X1000000Y0D02*X1000000Y-1I-1000000J0D01*M02*';
    const geometry = interpretGerber(source).geometry;
    if (!layer || !geometry) throw new Error('Missing arc');
    original.board = withLayers([
      { ...layer, source, geometry },
      ...original.board.layers.slice(1),
    ]);
    const restored = (await decodeProject(await encodeProject(original))).board.layers[0]?.geometry;
    if (!restored) throw new Error('Missing restored arc');
    expect(restored.sourceOperations?.[0]?.metadata.arcDraw?.offset).toEqual({ x: -1, y: 0 });
    expect(
      interpretGerber(exportGerber(restored), { allowLegacySyntax: false }).geometry?.contours,
    ).toEqual(geometry.contours);
  });

  it('preserves analytic profile centrelines with zero resolved material', async () => {
    const original = await snapshot();
    const source =
      '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Profile,NP*%%ADD10C,0*%D10*G75*G03*X4000000Y3000000D02*I-1000000J0D01*M02*';
    const [layer] = await importFiles(
      [{ name: 'profile.gbr', size: source.length, text: async () => source }],
      () => 'profile',
    );
    if (!layer?.geometry) throw new Error('Missing profile');
    original.board = withLayers([layer]);
    original.selected = layer.id;
    const restored = (await decodeProject(await encodeProject(original))).board.layers[0]?.geometry;
    expect(restored?.boundsMm).toBeNull();
    expect(restored?.gerberProfilePaths).toHaveLength(1);
    expect(restored?.gerberProfilePaths).toEqual(layer.geometry.gerberProfilePaths);
  });

  it('retains distinct slot chains across project reopening', async () => {
    const original = await snapshot();
    const source =
      '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Plated,1,2,PTH,Rout*%%ADD10C,0.2*%D10*G01*' +
      '%SRX2Y1I3J0*%X1000000Y1000000D02*X3000000D01*Y3000000D01*%SR*%M02*';
    const [layer] = await importFiles(
      [{ name: 'routes.gbr', size: source.length, text: async () => source }],
      () => 'routes',
    );
    if (!layer?.geometry) throw new Error('Missing routed slots');
    original.board = withLayers([layer]);
    original.selected = layer.id;
    const resumed = (await decodeProject(await encodeProject(original))).board.layers[0];
    const paths = resumed?.geometry?.sourceOperations?.map(({ metadata }) => metadata.routPath);
    expect(paths).toHaveLength(4);
    expect(paths?.[0]).toBe(paths?.[1]);
    expect(paths?.[2]).toBe(paths?.[3]);
    expect(paths?.[0]).not.toBe(paths?.[2]);
  });

  it('keeps distinct pin and net snapshots when moving one pad and reopening', async () => {
    const original = await snapshot();
    const layer = original.board.layers[0];
    const source =
      '%FSLAX26Y26*%%MOMM*%%TAconstructor,custom*%%TA.AperFunction,ComponentPad*%%ADD10C,1*%D10*%TO.N,A*%%TO.P,J1,1*%X0Y0D03*%TO.N,B*%%TO.P,J1,2*%X3000000Y0D03*M02*';
    const base = interpretGerber(source).geometry;
    const item = base && selectionItems(base)[0];
    if (!layer || !base || !item) throw new Error('Missing pad');
    const ids = [item.id];
    const moved = transformGeometry(artworkSubset(base, ids), {
      angle: 0,
      translation: { x: 0, y: 2 },
    });
    const geometry = replaceArtworkSubset(base, ids, moved);
    original.board = withLayers([
      { ...layer, source, geometry, artworkEdited: true },
      ...original.board.layers.slice(1),
    ]);
    const reopened = await decodeProject(await encodeProject(original));
    const restored = reopened.board.layers[0]?.geometry;
    if (!restored?.gerberAnchors) throw new Error('Missing anchors');
    const image = interpretGerber(exportGerber(restored, false, 'x1'));
    const attributed = interpretGerber(exportGerber(restored, false, 'x2'));
    expect(attributed.diagnostics).toEqual([]);
    expect(image.geometry?.contours).toEqual(attributed.geometry?.contours);
    expect(
      image.geometry?.sourceOperations?.every(
        (op) => !Object.keys(op.metadata.objectAttributes).length,
      ),
    ).toBe(true);
    expect(attributed.geometry?.sourceOperations).toHaveLength(2);
    for (const { metadata } of attributed.geometry?.sourceOperations ?? []) {
      expect(metadata.objectAttributes['.N']).toEqual([metadata.flash?.origin.x ? 'B' : 'A']);
      expect(metadata.objectAttributes['.P']).toEqual(['J1', metadata.flash?.origin.x ? '2' : '1']);
      expect(metadata.apertureAttributes['.AperFunction']).toEqual(['ComponentPad']);
    }
    expect(restored.gerberAnchors).toHaveLength(2);
    for (const pad of restored.gerberAnchors) {
      expect(pad.objectAttributes?.['.N']).toEqual([pad.point.x ? 'B' : 'A']);
      expect(pad.objectAttributes?.['.P']).toEqual(['J1', pad.point.x ? '2' : '1']);
      expect(pad.apertureAttributes?.constructor).toEqual(['custom']);
      expect(pad.apertureAttributes?.['.AperFunction']).toEqual(['ComponentPad']);
    }
  });

  it('round-trips the placed member origins and attributes of aperture blocks', async () => {
    const original = await snapshot();
    const layer = original.board.layers[0];
    const source =
      '%FSLAX66Y66*%%MOMM*%%ADD10C,0.5*%%ABD11*%D10*%TO.P,J1,1*%%TO.N,A*%' +
      'X1000000Y0D03*%TD*%%AB*%%LR90*%D11*X2000000Y3000000D03*M02*';
    const { geometry } = interpretGerber(source, { allowLegacySyntax: false });
    if (!layer || !geometry) throw new Error('Missing aperture block');
    original.board = withLayers([{ ...layer, source, geometry }]);
    const reopened = await decodeProject(await encodeProject(original));
    const member = reopened.board.layers[0]?.geometry?.sourceOperations?.[0]?.metadata;
    expect(member?.blockPath).toEqual([{ index: 0, origin: { x: 2, y: 4 } }]);
    expect(member?.contained?.[0]?.objectAttributes).toEqual({ '.P': ['J1', '1'], '.N': ['A'] });
  });

  it('preserves Boolean references and refuses a missing capability', async () => {
    const original = await snapshot(),
      layer = original.board.layers[0];
    if (!layer?.geometry) throw new Error('Missing geometry.');
    const a = {
      id: 'a',
      enabled: true,
      polarity: 'dark' as const,
      primitive: { kind: 'circle' as const, centre: { x: 20, y: 0 }, radius: 1 },
    };
    const b = { ...a, id: 'b', primitive: { ...a.primitive, radius: 0.5 } };
    const result = {
      ...a,
      id: 'result',
      boolean: { operation: 'subtract' as const, operands: ['a', 'b'] as const },
    };
    const definitions = freezeDrawings([a, b, result]),
      geometry = replayDrawings(layer.geometry, definitions);
    original.board = withLayers([
      {
        ...layer,
        geometry,
        boundsMm: geometry.boundsMm,
        drawingBase: layer.geometry,
        drawings: definitions,
      },
    ]);
    const bytes = await encodeProject(original),
      restored = await decodeProject(bytes);
    expect(restored.board.layers[0]?.drawings).toEqual(definitions);
    await expect(
      decodeProject(
        await modifyManifest(bytes, (m) => {
          m.requiredFeatures = (m.requiredFeatures as string[]).filter(
            (f) => f !== 'drawing-booleans-v1',
          );
        }),
      ),
    ).rejects.toThrow('capability');
  });
  it('reopens polar array operands and permits changing count without losing the baseline', async () => {
    const original = await snapshot(),
      layer = original.board.layers[0];
    if (!layer?.geometry) throw new Error('Missing fixture.');
    const definitions = freezeDrawings([
      {
        id: 'polar',
        enabled: true,
        polarity: 'dark',
        primitive: { kind: 'circle', centre: { x: 25, y: 0 }, radius: 1 },
        array: { kind: 'polar', count: 4, centre: { x: 20, y: 0 }, sweep: 360, rotateItems: false },
      },
    ]);
    const geometry = replayDrawings(layer.geometry, definitions);
    original.board = withLayers([
      {
        ...layer,
        geometry,
        boundsMm: geometry.boundsMm,
        drawingBase: layer.geometry,
        drawings: definitions,
      },
    ]);
    const bytes = await encodeProject(original),
      restored = await decodeProject(bytes),
      saved = restored.board.layers[0],
      definition = saved?.drawings?.[0];
    expect(definition).toEqual(definitions[0]);
    expect(saved?.geometry?.areaMm2).toBeCloseTo(48 + 4 * Math.PI, 8);
    if (!saved?.drawingBase || !definition || definition.array?.kind !== 'polar')
      throw new Error('Missing polar operands.');
    expect(
      replayDrawings(saved.drawingBase, [
        { ...definition, array: { ...definition.array, count: 8 } },
      ]).areaMm2,
    ).toBeCloseTo(48 + 8 * Math.PI, 8);
    await expect(
      decodeProject(
        await modifyManifest(bytes, (m) => {
          m.requiredFeatures = (m.requiredFeatures as string[]).filter(
            (f) => f !== 'polar-arrays-v1',
          );
        }),
      ),
    ).rejects.toThrow('capability');
  });
  it('retains editable rectangular array settings and capability admission', async () => {
    const original = await snapshot(),
      layer = original.board.layers[0];
    if (!layer?.geometry) throw new Error('Missing fixture.');
    const definitions = freezeDrawings([
      {
        id: 'array',
        enabled: true,
        polarity: 'dark',
        primitive: { kind: 'circle', centre: { x: 20, y: 0 }, radius: 1 },
        array: {
          kind: 'rectangular',
          rows: 2,
          columns: 3,
          columnPitch: 10,
          rowPitch: 20,
          angle: 0,
        },
      },
    ]);
    const geometry = replayDrawings(layer.geometry, definitions);
    original.board = withLayers([
      {
        ...layer,
        geometry,
        boundsMm: geometry.boundsMm,
        drawingBase: layer.geometry,
        drawings: definitions,
      },
    ]);
    const bytes = await encodeProject(original),
      restored = await decodeProject(bytes);
    expect(restored.board.layers[0]?.drawings).toEqual(definitions);
    expect(restored.board.layers[0]?.geometry?.areaMm2).toBeCloseTo(48 + 6 * Math.PI, 8);
    await expect(
      decodeProject(
        await modifyManifest(bytes, (m) => {
          m.requiredFeatures = (m.requiredFeatures as string[]).filter(
            (f) => f !== 'rectangular-arrays-v1',
          );
        }),
      ),
    ).rejects.toThrow('capability');
  });
  it('preserves editable operands and baseline and permits dimension changes after reopen', async () => {
    const original = await snapshot(),
      layer = original.board.layers[0];
    if (!layer?.geometry) throw new Error('Missing independent F004 input.');
    const definitions = freezeDrawings([
      {
        id: 'drawn-circle',
        enabled: true,
        polarity: 'dark',
        primitive: { kind: 'circle', centre: { x: 20, y: 0 }, radius: 1 },
      },
    ]);
    const geometry = replayDrawings(layer.geometry, definitions);
    original.board = withLayers(
      original.board.layers.map((item) =>
        item.id === layer.id
          ? {
              ...item,
              geometry,
              boundsMm: geometry.boundsMm,
              drawingBase: layer.geometry,
              drawings: definitions,
            }
          : item,
      ),
    );
    const bytes = await encodeProject(original),
      restored = await decodeProject(bytes),
      saved = restored.board.layers[0];
    expect(saved?.drawings).toEqual(definitions);
    expect(Object.isFrozen(saved?.drawings?.[0]?.primitive)).toBe(true);
    expect(saved?.geometry?.areaMm2).toBeCloseTo(48 + Math.PI, 8);
    if (!saved?.drawingBase) throw new Error('Missing saved drawing baseline.');
    const definition = definitions[0];
    if (!definition) throw new Error('Missing drawing definition.');
    const adjusted = replayDrawings(saved.drawingBase, [
      { ...definition, primitive: { kind: 'circle', centre: { x: 20, y: 0 }, radius: 2 } },
    ]);
    expect(adjusted.areaMm2).toBeCloseTo(48 + 4 * Math.PI, 8);
    expect(adjusted.holes).toBe(1);
    await expect(
      decodeProject(
        await modifyManifest(bytes, (m) => {
          m.requiredFeatures = (m.requiredFeatures as string[]).filter(
            (feature) => feature !== 'editable-drawings-v1',
          );
        }),
      ),
    ).rejects.toThrow('capability');
    await expect(
      decodeProject(
        await modifyManifest(bytes, (m) => {
          const layer = (m.layers as Record<string, unknown>[])[0];
          if (layer) layer.drawingBase = null;
        }),
      ),
    ).rejects.toThrow('baseline');
  });
  it('persists per-layer preview styles and rejects invalid style values', async () => {
    const original = await snapshot();
    original.board = withLayers(
      original.board.layers.map((layer, index) => ({
        ...layer,
        viewMode: index === 0 ? 'outlines' : 'filled',
      })),
    );
    const bytes = await encodeProject(original);
    const restored = await decodeProject(bytes);
    expect(restored.board.layers.map((layer) => layer.viewMode)).toEqual([
      'outlines',
      'filled',
      'filled',
    ]);
    expect(restored.board.layers[0]?.geometry?.boundsMm).toEqual(
      original.board.layers[0]?.geometry?.boundsMm,
    );
    const bad = await modifyManifest(bytes, (manifest) => {
      const layer = (manifest.layers as { viewMode: string }[])[0];
      if (!layer) throw new Error('Missing test layer');
      layer.viewMode = 'wireframe';
    });
    await expect(decodeProject(bad)).rejects.toThrow();
  });
  it('preserves supported large aperture identifiers instead of applying an array-count limit', async () => {
    const original = await snapshot();
    // Changing the D-code leaves approved F005's independently specified 24 mm² rectangle unchanged.
    const source = readFileSync('tests/fixtures/gerber/f005-layer-mm-rectangle.gbr', 'utf8')
      .replace('ADD10R', 'ADD1000001R')
      .replace('D10*', 'D1000001*');
    original.board = withLayers(
      await importFiles(
        [{ name: 'high-code.gbr', size: source.length, text: async () => source }],
        () => 'high-code',
      ),
    );
    original.selected = 'high-code';
    const saved = await decodeProject(await encodeProject(original));
    expect(saved.board.layers[0]?.geometry?.areaMm2).toBe(24);
    expect(saved.board.layers[0]?.objectMetadata?.[0]?.aperture).toBe(1_000_001);
  });
  it('retains aligned layers, exact holes, source inspection, display/settings and camera', async () => {
    const original = await snapshot();
    original.board = withLayers(
      original.board.layers.map((layer, index) => ({
        ...layer,
        displayName: `Saved ${index}`,
        visible: index !== 2,
        colour: '#123abc',
        opacity: 0.4,
        classification: 'copper',
        classificationSource: 'manual',
      })),
    );
    const bytes = await encodeProject(original);
    const result = await decodeProject(bytes);
    expect(result.settings).toEqual(original.settings);
    expect(result.viewer).toEqual(original.viewer);
    expect(result.selected).toBe('layer-1');
    // JSON normalises signed zero; +/-0 bulges both mean a straight edge and carry no geometric distinction.
    expect(result.board.layers.map((layer) => layer.geometry)).toEqual(
      JSON.parse(JSON.stringify(original.board.layers.map((layer) => layer.geometry))),
    );
    expect(result.board.layers[0]?.geometry?.areaMm2).toBe(48);
    expect(result.board.layers[0]?.geometry?.holes).toBe(1);
    expect(
      containsPoint(result.board.layers[0]?.geometry as GeometryDocument, { x: 5, y: 5 }),
    ).toBe(false);
    expect(result.board.layers[1]?.boundsMm).toEqual({
      min: { x: 22.4, y: 10.7 },
      max: { x: 28.4, y: 14.7 },
    });
    expect(result.board.layers[2]?.sourceUnits).toBe('in');
    expect(result.board.layers[0]?.parseResult).toEqual(original.board.layers[0]?.parseResult);
    expect(result.board.layers[0]?.interpretationOptions).toEqual(gerberOptions);
    expect(result.board.layers[0]?.objectMetadata).toEqual(
      original.board.layers[0]?.objectMetadata,
    );
    expect(Object.isFrozen(result.board.layers[0]?.geometry?.contours)).toBe(true);
    expect(result.board.layers[2]?.visible).toBe(false);
    expect(result.board.layers[1]?.colour).toBe('#123abc');
    const files = extractZip(bytes, () => {}, projectLimits);
    expect(bytes.length).toBeLessThan(files.reduce((sum, entry) => sum + entry.bytes.length, 0));
    const manifest = strFromU8(
      files.find((entry) => entry.name === 'project.json')?.bytes as Uint8Array,
    );
    expect(manifest).not.toMatch(/parseResult|processingMs|artworkHistory|clipboard/);
  });
  it('deduplicates sources/geometry shared by layer copies and preserves immutable identity', async () => {
    const original = await snapshot();
    const layer = original.board.layers[0];
    if (!layer) throw new Error('Missing reference layer');
    original.board = withLayers([layer, { ...layer, id: 'copy', displayName: 'Copy' }]);
    const bytes = await encodeProject(original);
    const entries = extractZip(bytes, () => {}, projectLimits);
    expect(entries.filter((entry) => entry.name.startsWith('geometry/'))).toHaveLength(1);
    expect(entries.filter((entry) => entry.name.startsWith('sources/'))).toHaveLength(1);
    const reopened = await decodeProject(bytes);
    expect(reopened.board.layers[0]?.geometry).toBe(reopened.board.layers[1]?.geometry);
  });
  it('charges each hydrated recipe once, including distinct recipes with the same source', async () => {
    const state = await snapshot();
    const layer = state.board.layers[0];
    if (!layer?.geometry) throw new Error('Missing fixture geometry.');
    const recipe = (filename: string) =>
      JSON.stringify({
        filename,
        text: 'x'.repeat(24000),
        units: 'mm',
        layers: [],
        referenceIds: [],
        instances: [],
        alignment: defaultAlignment,
        boundary: null,
        minimumWebMm: 0,
      });
    const operation = {
      id: 'a',
      name: 'a',
      enabled: false,
      inputGeometry: layer.geometry,
      removalMask: layer.geometry,
      inserted: layer.geometry,
      recipe: recipe('a.dxf'),
    };
    const project = (second: string) => ({
      ...state,
      selected: layer.id,
      board: withLayers([
        replacementLayer(
          layer,
          [operation, { ...operation, id: 'b', recipe: second }],
          operation.inputGeometry,
        ),
      ]),
    });
    const shared = project(operation.recipe);
    const distinct = project(recipe('b.dxf'));
    const encoded = await encodeProject(distinct);
    // Both raw archives fit. Use exactly one hydrated string's charge to exercise the boundary
    // without allocating a production-sized project or mutating the live configuration.
    vi.resetModules();
    vi.doMock('../../packages/project/dist/generated/gerber-config.js', () => ({
      default: {
        ...configuration,
        project: { ...configuration.project, total: operation.recipe.length * 2 },
      },
    }));
    try {
      const codec = await import('../../apps/web/project/codec');
      const reopened = await codec.decodeProject(await codec.encodeProject(shared));
      expect(reopened.board.layers[0]?.artworkReplacements?.map((op) => op.recipe)).toEqual([
        operation.recipe,
        operation.recipe,
      ]);
      await expect(codec.encodeProject(distinct)).rejects.toThrow('Hydrated replacement recipes');
      await expect(codec.decodeProject(encoded)).rejects.toThrow('Hydrated replacement recipes');
    } finally {
      vi.doUnmock('../../packages/project/dist/generated/gerber-config.js');
      vi.resetModules();
    }
  });
  it.each(['dxf', 'dxf-openings', 'dxf-header', 'svg', 'gbr', 'library', 'dcode'] as const)(
    'keeps %s replacement bases, masks and adjustment recipes independently of undo',
    async (format) => {
      const original = await snapshot();
      const layer = original.board.layers[1];
      const pattern =
        format === 'dxf-openings'
          ? resolveDxf(
              readDxf(readFileSync('tests/fixtures/dxf-simplification/grid.dxf', 'utf8')),
              'mm',
              ['0'],
              { mode: 'openings', types: ['CIRCLE'] },
            )
          : format === 'dxf-header'
            ? resolveDxf(
                readDxf(readFileSync('tests/fixtures/dxf-supplier/units-cm.dxf', 'utf8')),
                'header',
                ['0'],
              )
            : original.board.layers[0]?.geometry;
      if (!layer?.geometry || !pattern) throw new Error('Missing reference geometry');
      const items = selectionItems(layer.geometry);
      const referenceIds = items.map((item) => item.id);
      const instances = [referenceInstance(referenceIds)];
      const request = {
        base: layer.geometry,
        pattern,
        referenceIds,
        instances,
        alignment: defaultAlignment,
        boundary: null,
        minimumWebMm: 0,
      };
      const preview = prepareReplacement(request);
      const recipe = JSON.stringify({
        format: ['library', 'dcode', 'dxf-openings', 'dxf-header'].includes(format)
          ? 'dxf'
          : format,
        ...(format === 'dxf-openings'
          ? { dxfSettings: { mode: 'openings', types: ['CIRCLE'] } }
          : {}),
        ...(format === 'library' || format === 'dcode' ? { libraryPattern: pattern } : {}),
        ...(format === 'dcode'
          ? {
              libraryDcode: {
                key: dcodeTargets(layer.geometry)[0]?.key,
                indices: [0],
                anchor: { x: 5, y: 5 },
                flashesOnly: false,
              },
            }
          : {}),
        text:
          format === 'dxf-openings'
            ? readFileSync('tests/fixtures/dxf-simplification/grid.dxf', 'utf8')
            : format === 'svg'
              ? '<svg xmlns="http://www.w3.org/2000/svg" width="8mm" height="8mm" viewBox="0 0 8 8"><path fill-rule="evenodd" d="M0 0H8V8H0Z M2 2H6V6H2Z"/></svg>'
              : format === 'gbr'
                ? readFileSync('tests/fixtures/gerber/f004-clear-hole.gbr', 'utf8')
                : format === 'dxf-header'
                  ? readFileSync('tests/fixtures/dxf-supplier/units-cm.dxf', 'utf8')
                  : readFileSync('tests/fixtures/stencil/windows.dxf', 'utf8'),
        filename: `pattern.${format}`,
        ...(format === 'gbr' ? { interpretationOptions: gerberOptions } : {}),
        units: format === 'dxf-header' ? 'header' : 'mm',
        layers: ['0'],
        referenceIds,
        instances,
        alignment: defaultAlignment,
        boundary: null,
        minimumWebMm: 0,
      });
      const operation = {
        id: 'replacement-1',
        name: 'Replace',
        enabled: true,
        inputGeometry: layer.geometry,
        removalMask: preview.removalMask,
        inserted: preview.inserted,
        recipe,
      };
      original.board = withLayers([replacementLayer(layer, [operation], preview.geometry)]);
      original.selected = layer.id;
      const encoded = await encodeProject(original);
      const result = await decodeProject(encoded);
      if (format === 'dcode') {
        // Sharing a hydrated recipe cannot transfer occurrence ownership to a different baseline.
        const invalid = await modifyManifest(encoded, (m) => {
          const [stored] = m.layers as { artworkReplacements: Record<string, unknown>[] }[];
          const first = stored?.artworkReplacements[0];
          if (!stored || !first) throw new Error('Missing saved D-code operation.');
          stored.artworkReplacements.push({
            ...first,
            id: 'other-owner',
            inputGeometry: first.inserted,
          });
        });
        await expect(decodeProject(invalid)).rejects.toThrow('occurrence references');
      }
      if (format === 'dxf-openings')
        await expect(
          decodeProject(
            await modifyManifest(encoded, (m) => {
              m.requiredFeatures = (m.requiredFeatures as string[]).filter(
                (f) => f !== 'dxf-boundary-selection-v1',
              );
            }),
          ),
        ).rejects.toThrow('capability');
      if (format === 'dxf-header')
        await expect(
          decodeProject(
            await modifyManifest(encoded, (m) => {
              m.requiredFeatures = (m.requiredFeatures as string[]).filter(
                (f) => f !== 'dxf-header-units-v1',
              );
            }),
          ),
        ).rejects.toThrow('capability');
      const saved = result.board.layers[0];
      expect(saved?.artworkReplacements?.[0]?.recipe).toBe(recipe);
      expect(saved?.artworkReplacements?.[0]?.inputGeometry).toBe(saved?.artworkReplacementBase);
      if (!saved?.artworkReplacementBase) throw new Error('Missing saved replacement base');
      expect(
        replayReplacements(
          saved.artworkReplacementBase,
          (saved.artworkReplacements ?? []).map((entry) => ({ ...entry, enabled: false })),
        ),
      ).toEqual(layer.geometry);
      // Independent components can be enumerated differently after immutable project admission.
      const replayed = replayReplacements(
        saved.artworkReplacementBase,
        saved.artworkReplacements ?? [],
      );
      expect(replayed.contours.map((c) => JSON.stringify(c)).sort()).toEqual(
        saved.geometry?.contours.map((c) => JSON.stringify(c)).sort(),
      );
    },
  );
  it('restores named measurement owners and free points without serialising runtime picks', async () => {
    const original = await snapshot();
    const pick = inspectionLayers(original.board)[0]?.artwork[0];
    if (!pick) throw new Error('Missing inspected item');
    original.viewer.pins = serialisePins([
      {
        id: 4,
        label: 'Board width',
        kind: 'point',
        clearance: null,
        targets: [
          { point: { x: 1, y: 2 }, label: 'Edge', pick },
          { point: { x: 3, y: 4 }, label: 'Free', pick: null },
        ],
      },
    ]);
    const saved = await decodeProject(await encodeProject(original));
    const pins = restorePins(saved.viewer, saved.board);
    expect(pins[0]?.targets[0]?.pick?.layer).toBe(saved.board.layers[0]);
    expect(pins[0]?.targets[1]?.pick).toBeNull();
    expect(serialisePins(pins)).toEqual(original.viewer.pins);
  });
  it('reopens ready layers alongside an import that exhausted the parser budget', async () => {
    const original = await snapshot();
    const source = `${'G04 review*\n'.repeat(gerberOptions.maxCommands)}M02*`;
    const [rejected] = await importFiles(
      [{ name: 'limited.gbr', size: source.length, text: async () => source }],
      () => 'limited',
    );
    if (rejected?.state !== 'error') throw new Error('Expected a rejected import.');
    expect(rejected.diagnostics.some((d) => d.code === 'RESOURCE_LIMIT')).toBe(true);
    original.board = withLayers([...original.board.layers, rejected]);
    const { board } = await decodeProject(await encodeProject(original));
    expect(board.layers.at(-1)).toMatchObject({
      state: 'error',
      source,
      diagnostics: rejected.diagnostics,
      parseResult: null,
    });
    expect(board.layers[0]?.geometry?.areaMm2).toBe(48);
  });
  it('round-trips empty and rejected layers and byte sources', async () => {
    const original = await snapshot();
    const layer = original.board.layers[0];
    if (!layer) throw new Error('Missing layer');
    original.board = withLayers([
      {
        ...layer,
        state: 'error',
        source: strToU8('invalid gerber'),
        geometry: null,
        boundsMm: null,
        diagnostics: [{ severity: 'error', code: 'INVALID', message: 'Invalid source' }],
      },
    ]);
    const result = await decodeProject(await encodeProject(original));
    expect(result.board.layers[0]?.state).toBe('error');
    expect(result.board.layers[0]?.source).toEqual(strToU8('invalid gerber'));
    expect(result.board.layers[0]?.geometry).toBeNull();
    original.board = withLayers([]);
    original.selected = null;
    original.viewer = { camera: initialCamera, pins: [] };
    expect((await decodeProject(await encodeProject(original))).board.layers).toEqual([]);
  });
  it('rejects relabelling a Gerber asset as SVG instead of silently skipping its provenance', async () => {
    const bytes = await modifyManifest(await encodeProject(await snapshot()), (manifest) => {
      const layers = manifest.layers as Record<string, unknown>[];
      if (!layers[0]) throw new Error('Missing fixture layer.');
      layers[0].sourceFormat = 'svg';
    });
    await expect(decodeProject(bytes)).rejects.toThrow('Source format disagrees');
  });
  it('preserves optional future extension fields when resaving a known format', async () => {
    const bytes = await modifyManifest(await encodeProject(await snapshot()), (manifest) => {
      manifest.extensions = { fixtureNotes: 'Future optional data' };
      manifest.futureOptional = { value: 42 };
      (manifest.settings as Record<string, unknown>).futureSetting = true;
      ((manifest.settings as Record<string, unknown>).pdf as Record<string, unknown>).futurePdf =
        'retained';
    });
    const reopened = await decodeProject(bytes);
    const saved = await decodeProject(await encodeProject(reopened));
    expect(saved.extras?.extensions).toEqual({ fixtureNotes: 'Future optional data' });
    expect(saved.extras?.futureOptional).toEqual({ value: 42 });
    expect(saved.extras?.settings).toMatchObject({
      futureSetting: true,
      pdf: { futurePdf: 'retained' },
    });
  });
  for (const [name, change, message] of [
    [
      'version',
      (m: Record<string, unknown>) => {
        m.version = 2;
      },
      /version/,
    ],
    [
      'required feature',
      (m: Record<string, unknown>) => {
        m.requiredFeatures = ['future-required'];
      },
      /requires features/,
    ],
    [
      'world units',
      (m: Record<string, unknown>) => {
        m.worldUnits = 'in';
      },
      /manifest/,
    ],
    [
      'camera',
      (m: Record<string, unknown>) => {
        (m.viewer as Record<string, unknown>).camera = { centre: { x: 0, y: 0 }, pixelsPerMm: 0 };
      },
      /manifest/,
    ],
    [
      'active layer',
      (m: Record<string, unknown>) => {
        m.selected = 'missing';
      },
      /active layer/,
    ],
    [
      'prototype key',
      (m: Record<string, unknown>) => {
        m.extensions = JSON.parse('{"__proto__":{"unsafe":true}}');
      },
      /Unsafe/,
    ],
  ] as const) {
    it(`rejects invalid ${name} before returning a project`, async () => {
      const bytes = await modifyManifest(await encodeProject(await snapshot()), change);
      await expect(decodeProject(bytes)).rejects.toThrow(message);
    });
  }
  it('rejects missing assets, inconsistent geometry and corrupted asset hashes', async () => {
    const bytes = await encodeProject(await snapshot());
    const missing = await modifyManifest(bytes, (_manifest, files) => {
      delete files[Object.keys(files).find((key) => key.startsWith('geometry/')) as string];
    });
    await expect(decodeProject(missing)).rejects.toThrow('Missing geometry');
    const corrupted = await modifyManifest(bytes, (_manifest, files) => {
      const key = Object.keys(files).find((key) => key.startsWith('geometry/')) as string;
      files[key] = strToU8('{}');
    });
    await expect(decodeProject(corrupted)).rejects.toThrow('checksum');
    const original = await snapshot();
    const first = original.board.layers[0];
    if (!first?.geometry) throw new Error('Missing geometry');
    original.board = withLayers([{ ...first, geometry: { ...first.geometry, areaMm2: 49 } }]);
    await expect(encodeProject(original)).rejects.toThrow('area or topology');
  });
  it('rejects malformed, truncated and oversized archives and invalid save state', async () => {
    await expect(decodeProject(new Uint8Array(22))).rejects.toThrow('Missing ZIP');
    await expect(decodeProject(new Uint8Array(projectLimits.compressed + 1))).rejects.toThrow(
      'size',
    );
    const bytes = await encodeProject(await snapshot());
    await expect(decodeProject(bytes.slice(0, -1))).rejects.toThrow();
    const original = await snapshot();
    original.board = withLayers(
      original.board.layers.map((layer) => ({ ...layer, state: 'pending' })),
    );
    await expect(encodeProject(original)).rejects.toThrow('imports to finish');
  });
});

it('round-trips editable stencil targets and refuses a missing capability before opening', async () => {
  const { makeStencilOperation } = await import('../../apps/web/artwork/stencil-modifications');
  const original = await snapshot();
  const layer = original.board.layers[1];
  if (!layer?.geometry) throw new Error('Missing layer');
  const operation = makeStencilOperation(
    layer.geometry,
    {
      version: 1,
      mode: 'flashes',
      targets: ['0'],
      flashesOnly: false,
      edit: { kind: 'dimensions', widthPercent: 50, heightPercent: 100 },
    },
    'Stencil',
    'stencil',
  );
  const geometry = replayReplacements(layer.geometry, [operation]);
  original.board = withLayers([replacementLayer(layer, [operation], geometry)]);
  original.selected = layer.id;
  const bytes = await encodeProject(original);
  const reopened = await decodeProject(bytes);
  const result = reopened.board.layers[0];
  if (!result?.artworkReplacementBase) throw new Error('Missing replay base');
  expect(
    replayReplacements(result.artworkReplacementBase, result.artworkReplacements ?? []).areaMm2,
  ).toBe(12);
  const invalid = await modifyManifest(bytes, (manifest) => {
    manifest.requiredFeatures = (manifest.requiredFeatures as string[]).filter(
      (f) => f !== 'stencil-modifications-v1',
    );
  });
  await expect(decodeProject(invalid)).rejects.toThrow('capability');
});

it('round-trips directional parameters and rejects a missing directional capability', async () => {
  const { makeStencilOperation } = await import('../../apps/web/artwork/stencil-modifications');
  const original = await snapshot(),
    layer = original.board.layers[1];
  if (!layer?.geometry) throw new Error('Missing source');
  const recipe = {
    version: 1 as const,
    mode: 'flashes' as const,
    targets: ['0'],
    flashesOnly: false,
    frame: { axes: 'local' as const, angleDegrees: 0 },
    directions: [{ target: '0', worldDegrees: 37 }],
    edit: {
      kind: 'shape' as const,
      shape: 'u' as const,
      widthMm: 4,
      heightMm: 2,
      radiusMm: 0.1,
      rotationDegrees: 0,
      anchor: 'centre' as const,
      offset: { x: 0, y: 0 },
      depth: 25,
      mouth: 50,
      parameterUnits: 'percent' as const,
      splitGapMm: 0,
      flipX: true,
      directionConfirmed: true,
    },
  };
  const op = makeStencilOperation(layer.geometry, recipe, 'Directional', 'directional');
  original.board = withLayers([
    replacementLayer(layer, [op], replayReplacements(layer.geometry, [op])),
  ]);
  original.selected = layer.id;
  const bytes = await encodeProject(original),
    reopened = await decodeProject(bytes);
  const saved = reopened.board.layers[0];
  if (!saved?.artworkReplacementBase) throw new Error('Missing saved base');
  expect(JSON.parse(saved.artworkReplacements?.[0]?.recipe ?? '{}').stencil).toEqual(recipe);
  expect(
    replayReplacements(saved.artworkReplacementBase, saved.artworkReplacements ?? []).areaMm2,
  ).toBeCloseTo(op.inserted.areaMm2, 8);
  const invalid = await modifyManifest(bytes, (m) => {
    m.requiredFeatures = (m.requiredFeatures as string[]).filter(
      (f) => f !== 'stencil-directional-v1',
    );
  });
  await expect(decodeProject(invalid)).rejects.toThrow('capability');
});

it.each(['stencil-grids-v1', 'stencil-grid-coverage-solve-v1'] as const)(
  'round-trips advanced grid settings and requires %s',
  async (capability) => {
    const { makeStencilOperation } = await import('../../apps/web/artwork/stencil-modifications');
    const { defaultGrid } = await import('../../apps/web/artwork/stencil-grid');
    const original = await snapshot(),
      layer = original.board.layers[1];
    if (!layer?.geometry) throw new Error('Missing source');
    const automatic = capability === 'stencil-grid-coverage-solve-v1';
    const edit = {
      ...defaultGrid,
      columns: 2,
      marginXmm: 0.1,
      marginYmm: 0.1,
      radiusMm: 0,
      ...(automatic ? { coveragePercent: 20, coverageSolve: 'webXmm' as const } : {}),
    };
    const op = makeStencilOperation(
      layer.geometry,
      { version: 1, mode: 'flashes', targets: ['0'], flashesOnly: false, edit },
      'Grid',
      'grid',
    );
    original.board = withLayers([
      replacementLayer(layer, [op], replayReplacements(layer.geometry, [op])),
    ]);
    original.selected = layer.id;
    const bytes = await encodeProject(original);
    const saved = (await decodeProject(bytes)).board.layers[0];
    expect(JSON.parse(saved?.artworkReplacements?.[0]?.recipe ?? '{}').stencil.edit).toEqual(edit);
    if (!saved?.artworkReplacementBase) throw new Error('Missing saved grid base');
    expect(
      replayReplacements(saved.artworkReplacementBase, saved.artworkReplacements ?? []).areaMm2,
    ).toBeCloseTo(original.board.layers[0]?.geometry?.areaMm2 ?? NaN, 8);
    const invalid = await modifyManifest(bytes, (m) => {
      m.requiredFeatures = (m.requiredFeatures as string[]).filter((f) => f !== capability);
    });
    await expect(decodeProject(invalid)).rejects.toThrow('capability');
  },
);

it('keeps an immutable manufacturing profile in the project and rejects missing analysis capability', async () => {
  const { makeStencilOperation } = await import('../../apps/web/artwork/stencil-modifications'),
    { defaultProfileSnapshot } = await import('../../apps/web/artwork/stencil-analysis');
  const original = await snapshot(),
    layer = original.board.layers[1];
  if (!layer?.geometry) throw new Error('Missing source');
  const recipe = {
    version: 1 as const,
    mode: 'flashes' as const,
    targets: ['0'],
    flashesOnly: false,
    edit: { kind: 'area' as const, reductionPercent: 10 },
    profile: { ...defaultProfileSnapshot, name: 'Customer process', revision: 7 },
  };
  const op = makeStencilOperation(layer.geometry, recipe, 'Profile', 'profile');
  original.board = withLayers([
    replacementLayer(layer, [op], replayReplacements(layer.geometry, [op])),
  ]);
  original.selected = layer.id;
  const bytes = await encodeProject(original);
  expect(
    JSON.parse(
      (await decodeProject(bytes)).board.layers[0]?.artworkReplacements?.[0]?.recipe ?? '{}',
    ).stencil.profile,
  ).toEqual(recipe.profile);
  const invalid = await modifyManifest(bytes, (m) => {
    m.requiredFeatures = (m.requiredFeatures as string[]).filter(
      (f) => f !== 'stencil-analysis-profiles-v1',
    );
  });
  await expect(decodeProject(invalid)).rejects.toThrow('capability');
});

it('round-trips self-contained rule batches and refuses missing batch capability', async () => {
  const { attributeAssignments, makeStencilBatch } = await import(
    '../../apps/web/artwork/stencil-rules'
  );
  const { defaultProfileSnapshot } = await import('../../apps/web/artwork/stencil-analysis');
  const state = await snapshot(),
    layer = state.board.layers[1];
  if (!layer?.geometry) throw new Error('Missing layer');
  const ids = dcodeTargets(layer.geometry).flatMap((d) => d.indices.map(String));
  const setup = {
    version: 1 as const,
    mode: 'flashes' as const,
    assignments: attributeAssignments(layer.geometry),
    rules: [
      {
        id: 'occurrence-rule',
        revision: 1,
        kind: 'occurrence' as const,
        value: ids[0] ?? '',
        name: 'Reviewed reduction',
        template: {
          version: 1 as const,
          edit: { kind: 'area' as const, reductionPercent: 10, mixedUnits: { shortSide: 0.1 } },
          frame: { axes: 'local' as const, angleDegrees: 0 },
          profile: defaultProfileSnapshot,
          customer: 'A',
          family: 'QFN',
        },
      },
    ],
  };
  const operation = makeStencilBatch(
    layer.geometry,
    {
      version: 1,
      setup,
      accepted: [ids[0] ?? ''],
      manufacturing: { stepRegions: '0.12 mm, recorded only', wallTaper: 'Fabricator review' },
    },
    'batch',
  );
  const modified = replacementLayer(
    layer,
    [operation],
    replayReplacements(layer.geometry, [operation]),
  );
  const bytes = await encodeProject({
      ...state,
      board: withLayers(state.board.layers.map((l) => (l.id === layer.id ? modified : l))),
    }),
    restored = await decodeProject(bytes),
    saved = restored.board.layers[1];
  expect(JSON.parse(saved?.artworkReplacements?.[0]?.recipe ?? '{}').stencilBatch.setup).toEqual(
    setup,
  );
  expect(
    JSON.parse(saved?.artworkReplacements?.[0]?.recipe ?? '{}').stencilBatch.manufacturing
      .stepRegions,
  ).toContain('0.12 mm');
  await expect(
    decodeProject(
      await modifyManifest(bytes, (m) => {
        m.requiredFeatures = (m.requiredFeatures as string[]).filter(
          (f) => f !== 'stencil-manufacturing-notes-v1',
        );
      }),
    ),
  ).rejects.toThrow('capability');
  await expect(
    decodeProject(
      await modifyManifest(bytes, (m) => {
        m.requiredFeatures = (m.requiredFeatures as string[]).filter(
          (f) => f !== 'stencil-mixed-units-v1',
        );
      }),
    ),
  ).rejects.toThrow('stencil-mixed-units-v1');
  expect(
    replayReplacements(
      saved?.artworkReplacementBase as GeometryDocument,
      saved?.artworkReplacements ?? [],
    ).areaMm2,
  ).toBeCloseTo(modified.geometry?.areaMm2 ?? 0, 8);
  await expect(
    decodeProject(
      await modifyManifest(bytes, (m) => {
        m.requiredFeatures = (m.requiredFeatures as string[]).filter(
          (f) => f !== 'stencil-rule-batches-v1',
        );
      }),
    ),
  ).rejects.toThrow('capability');
});

it.each([false, true])(
  'round-trips proportional grid settings (mixed units: %s) and checks capabilities',
  async (mixed) => {
    const { makeStencilOperation } = await import('../../apps/web/artwork/stencil-modifications');
    const { defaultGrid } = await import('../../apps/web/artwork/stencil-grid');
    const original = await snapshot(),
      layer = original.board.layers[1];
    if (!layer?.geometry) throw new Error('Missing source');
    const edit = {
      ...defaultGrid,
      dimensionUnits: 'percent' as const,
      columns: 2,
      webXmm: 5,
      webYmm: 5,
      marginXmm: 2,
      marginYmm: 2,
      radiusMm: 0,
      ...(mixed && { mixedUnits: { webXmm: 0.01 } }),
    };
    const op = makeStencilOperation(
      layer.geometry,
      { version: 1, mode: 'flashes', targets: ['0'], flashesOnly: false, edit },
      'Grid',
      'grid',
    );
    original.board = withLayers([
      replacementLayer(layer, [op], replayReplacements(layer.geometry, [op])),
    ]);
    original.selected = layer.id;
    const bytes = await encodeProject(original);
    expect(
      JSON.parse(
        (await decodeProject(bytes)).board.layers[0]?.artworkReplacements?.[0]?.recipe ?? '{}',
      ).stencil.edit,
    ).toEqual(edit);
    const invalid = await modifyManifest(bytes, (m) => {
      m.requiredFeatures = (m.requiredFeatures as string[]).filter(
        (f) => f !== (mixed ? 'stencil-mixed-units-v1' : 'stencil-proportions-v1'),
      );
    });
    await expect(decodeProject(invalid)).rejects.toThrow('capability');
  },
);

it('replays locked pane coverage on reopen and checks its capability', async () => {
  const { makeStencilOperation } = await import('../../apps/web/artwork/stencil-modifications');
  const text = '%FSLAX66Y66*%\n%MOMM*%\n%ADD10R,4X2*%\nD10*\nX0Y0D03*\nM02*';
  const [layer] = await importFiles(
    [{ name: 'pane.gbr', size: text.length, text: async () => text }],
    () => 'pane-layer',
  );
  if (!layer?.geometry) throw new Error('Missing pane input');
  const recipe = {
    version: 1 as const,
    mode: 'flashes' as const,
    targets: ['0'],
    flashesOnly: false,
    edit: {
      kind: 'panes' as const,
      rows: 2,
      columns: 2,
      insetMm: 0.1,
      webMm: 0.2,
      coveragePercent: 59.5,
      coverageLock: 'inset' as const,
    },
  };
  const op = makeStencilOperation(layer.geometry, recipe, 'Locked inset', 'locked-pane-op');
  const original = await snapshot();
  original.board = withLayers([
    replacementLayer(layer, [op], replayReplacements(layer.geometry, [op])),
  ]);
  original.selected = layer.id;
  const bytes = await encodeProject(original);
  const saved = (await decodeProject(bytes)).board.layers[0];
  if (!saved?.artworkReplacementBase) throw new Error('Missing saved pane base');
  expect(JSON.parse(saved.artworkReplacements?.[0]?.recipe ?? '{}').stencil).toEqual(recipe);
  const output = replayReplacements(saved.artworkReplacementBase, saved.artworkReplacements ?? []);
  expect(Math.abs(output.areaMm2 - 4.76)).toBeLessThan(0.000008);
  const invalid = await modifyManifest(bytes, (m) => {
    m.requiredFeatures = (m.requiredFeatures as string[]).filter(
      (f) => f !== 'stencil-pane-coverage-lock-v1',
    );
  });
  await expect(decodeProject(invalid)).rejects.toThrow('stencil-pane-coverage-lock-v1');
});

const pairedShapes = [
  { shape: 'home', area: 15, capability: 'stencil-pairs-v1' },
  {
    shape: radiusInvertedHomePlateShape,
    area: 8,
    capability: 'stencil-shape-target-coverage-v1',
    shapeCoverage: { percent: 50, adjust: 'proportional' },
  },
  {
    shape: radiusInvertedHomePlateShape,
    area: 2 * 0.64 * (6.976 - 0.14 * Math.PI),
    capability: 'stencil-shape-reduction-first-v1',
    reductionFirstPercent: 36,
  },
  {
    shape: radiusInvertedHomePlateShape,
    area: 2 * (6.976 - 0.14 * Math.PI),
    capability: 'stencil-radius-inverted-home-plate-v1',
  },
  {
    shape: radiusInvertedHomePlateThreeArcShape,
    area: 2 * (6.976 - 0.14 * Math.PI),
    capability: 'stencil-radius-inverted-home-plate-3-arcs-v1',
  },
  {
    shape: radiusInvertedHomePlateThreeArcShape,
    area: 2 * 6.198031010131403,
    capability: 'stencil-radius-inverted-parameters-v1',
    parameters: {
      firstShoulderPercent: 25,
      notchWidthPercent: 60,
      secondShoulderPercent: 15,
      insetPercent: 40,
    },
  },
] as const;

it.each(pairedShapes)('round-trips $shape pairs with $capability', async (test) => {
  const { shape, area, capability } = test;
  const { makeStencilOperation } = await import('../../apps/web/artwork/stencil-modifications');
  const text = '%FSLAX66Y66*%\n%MOMM*%\n%ADD10R,4X2*%\nD10*\nX0Y0D03*\nX10000000Y0D03*\nM02*';
  const [layer] = await importFiles(
    [{ name: 'pair.gbr', size: text.length, text: async () => text }],
    () => 'pair-layer',
  );
  if (!layer?.geometry) throw new Error('Missing pair input');
  const targets = selectionItems(layer.geometry).map((item) => item.id);
  const a = targets[0],
    b = targets[1];
  if (!a || !b) throw new Error('Missing pair');
  const recipe = {
    version: 1 as const,
    mode: 'resolved' as const,
    targets,
    flashesOnly: false,
    pairing: { pairs: [[a, b] as const], facing: 'outward' as const },
    edit: {
      kind: 'shape' as const,
      shape,
      dimensionUnits: 'percent' as const,
      widthMm: 100,
      heightMm: 100,
      radiusMm: 0,
      depth: 25,
      mouth: 50,
      parameterUnits: 'percent' as const,
      splitGapMm: 0,
      rotationDegrees: 0,
      flipX: false,
      directionConfirmed: true,
      anchor: 'centre' as const,
      offset: { x: 0, y: 0 },
      ...('parameters' in test ? { radiusInverted: test.parameters } : {}),
      ...('shapeCoverage' in test ? { shapeCoverage: test.shapeCoverage } : {}),
      ...('reductionFirstPercent' in test
        ? { reductionFirstPercent: test.reductionFirstPercent }
        : {}),
    },
  };
  const op = makeStencilOperation(layer.geometry, recipe, 'Paired homes', 'pair-op');
  const original = await snapshot();
  original.board = withLayers([
    replacementLayer(layer, [op], replayReplacements(layer.geometry, [op])),
  ]);
  original.selected = layer.id;
  const bytes = await encodeProject(original),
    reopened = await decodeProject(bytes),
    saved = reopened.board.layers[0];
  if (!saved?.artworkReplacementBase) throw new Error('Missing saved pair base');
  expect(JSON.parse(saved.artworkReplacements?.[0]?.recipe ?? '{}').stencil).toEqual(recipe);
  expect(
    replayReplacements(saved.artworkReplacementBase, saved.artworkReplacements ?? []).areaMm2,
  ).toBeCloseTo(area, 7);
  const invalid = await modifyManifest(bytes, (m) => {
    m.requiredFeatures = (m.requiredFeatures as string[]).filter((f) => f !== capability);
  });
  await expect(decodeProject(invalid)).rejects.toThrow('capability');
});
