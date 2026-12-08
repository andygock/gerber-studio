import { resolveExposures, tessellate } from '@gerber-studio/geometry';
import { interpretGerber, validateInterpretationOptions } from '@gerber-studio/gerber-interpreter';
import Ajv from 'ajv';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateGerberConfiguration } from '../../apps/web/import/config';
import configuration from '../../gerber.config';

// These admission tests use elementary square/circle maths; no new geometry reference is generated.
const square = '%FSLAX66Y66*%%MOMM*%%ADD10R,1X1*%D10*X0Y0D03*M02*';

afterEach(() => {
  vi.doUnmock('../../packages/project/dist/generated/gerber-config.js');
  vi.doUnmock('../../packages/project/dist/generated/validators.cjs');
  vi.resetModules();
});

describe('resource configuration', () => {
  it('validates every resource group and keeps transport policy out of interpreter options', () => {
    const policy = validateGerberConfiguration(configuration);
    expect(policy.importLimits).toEqual(configuration.imports);
    expect(policy.zipLimits).toEqual(configuration.zip);
    expect(policy.projectLimits).toEqual(configuration.project);
    expect(policy.gerberOptions).not.toHaveProperty('imports');
    expect(policy.gerberOptions).not.toHaveProperty('stencilChecksUseGeometryTolerance');
    expect(validateGerberConfiguration({}).stencilChecksUseGeometryTolerance).toBe(false);
    expect(() =>
      validateGerberConfiguration({ stencilChecksUseGeometryTolerance: 'true' }),
    ).toThrow('stencilChecksUseGeometryTolerance must be a boolean');
    expect(Object.isFrozen(policy.importLimits)).toBe(true);
    expect(validateGerberConfiguration({ imports: { workers: 8 } }).importLimits.workers).toBe(8);
    expect(() => validateGerberConfiguration({ imports: { workers: 9 } })).toThrow(
      'imports.workers',
    );
    for (const group of ['imports', 'zip', 'project']) {
      expect(() => validateGerberConfiguration({ [group]: { typo: 1 } })).toThrow('Unknown');
      expect(() => validateGerberConfiguration({ [group]: null })).toThrow('object');
      const key = Object.keys(configuration[group as 'imports'])[0] ?? 'compressed';
      for (const value of [0, -1, 1.5, Infinity, '100', null])
        expect(() => validateGerberConfiguration({ [group]: { [key]: value } })).toThrow();
    }
    for (const key of [
      'maxSourceLength',
      'maxCommands',
      'maxDiagnostics',
      'maxRegionVertices',
      'maxGeometryVertices',
      'maxMacroPrimitives',
      'maxMoireOperations',
      'maxCoordinateMm',
    ]) {
      expect(() => validateInterpretationOptions({ [key]: 0 })).toThrow('positive safe integer');
      expect(() => validateInterpretationOptions({ [key]: 1.5 })).toThrow('positive safe integer');
    }
    expect(() => validateInterpretationOptions({ maxCoordinateMm: 3_000_000_000 })).toThrow(
      'clipping range',
    );
    expect(() =>
      validateInterpretationOptions({
        maxCoordinateMm: 10,
        negativeImageBoundsMm: { min: { x: -11, y: -1 }, max: { x: 1, y: 1 } },
      }),
    ).toThrow('±10 mm');
  });

  it('can restore geometry allowances for stencil findings through bundled configuration', async () => {
    vi.doMock('../../packages/project/dist/generated/gerber-config.js', () => ({
      default: { ...configuration, stencilChecksUseGeometryTolerance: true },
    }));
    const { checkStencil, defaultStencilProfile } = await import(
      '../../apps/web/artwork/stencil-checks'
    );
    // A 0.30 mm span with a 0.055 mm allowance per edge can fall below 0.20 mm.
    const geometry = resolveExposures([
      {
        polarity: 'dark',
        shape: { kind: 'rectangle', width: 0.3, height: 2, centre: { x: 0, y: 0 } },
      },
    ]);
    const report = checkStencil(
      { ...geometry, approximated: true, toleranceMm: 0.055 },
      defaultStencilProfile,
    );
    const expected = {
      kind: 'opening',
      severity: 'uncertain',
      value: 0.3,
      limit: 0.2,
      uncertainty: 0.11,
    };
    expect(report.findings).toMatchObject([
      { ...expected, message: 'Opening world-axis span below limit' },
      { ...expected, message: 'Narrow opening between non-adjacent boundaries' },
    ]);
  });

  it('allows source and command limits above the former hard caps, and reports exhaustion', () => {
    const large = `G04 ${'x'.repeat(1_000_001)}*${square}`;
    expect(interpretGerber(large).geometry).toBeNull();
    expect(interpretGerber(large, { maxSourceLength: large.length }).geometry?.areaMm2).toBe(1);
    const manyCommands = `${'G04 comment*'.repeat(40_001)}${square}`;
    expect(interpretGerber(manyCommands).geometry).toBeNull();
    expect(interpretGerber(manyCommands, { maxCommands: 40_100 }).geometry?.areaMm2).toBe(1);
    const incomplete = interpretGerber('BAD*BAD*BAD*', { maxDiagnostics: 2 });
    expect(incomplete.geometry).toBeNull();
    expect(incomplete.parseResult.diagnostics).toHaveLength(2);
    expect(incomplete.parseResult.diagnostics.some((d) => d.code === 'RESOURCE_LIMIT')).toBe(true);
  });

  it('preserves the precise parser limit and location on the rejected import layer', async () => {
    const { importFiles, importLimits } = await import('../../apps/web/import/board');
    const source = `%FSLAX66Y66*%%MOMM*%${'G04 comment*'.repeat(39_998)}\nM02*`;
    const layers = await importFiles(
      [
        { name: 'dense.gbr', size: source.length, text: async () => source },
        { name: 'large.gbr', size: importLimits.bytes + 1, text: async () => '' },
      ],
      () => 'layer',
    );
    expect(layers[0]).toMatchObject({
      state: 'error',
      geometry: null,
      diagnostics: [
        {
          code: 'RESOURCE_LIMIT',
          message: expect.stringContaining('Parsed 40000 Gerber commands (limit 40000).'),
          span: { startLine: 2, startColumn: 1 },
        },
      ],
    });
    expect(layers[1]?.diagnostics).toMatchObject([
      {
        code: 'RESOURCE_LIMIT',
        message: `File size is ${importLimits.bytes + 1} bytes (per-file limit ${importLimits.bytes} bytes).`,
      },
    ]);
  });

  it('applies physical, region and macro budgets per interpretation without leaking to later calls', () => {
    const far = square.replace('X0Y0D03', 'X100001000000Y0D03');
    expect(interpretGerber(far, { maxCoordinateMm: 100_000 }).geometry).toBeNull();
    expect(interpretGerber(far, { maxCoordinateMm: 100_001 }).geometry?.areaMm2).toBe(1);
    expect(interpretGerber(far).geometry?.areaMm2).toBe(1);
    const region =
      '%FSLAX66Y66*%%MOMM*%G36*X0Y0D02*X1000000Y0D01*X1000000Y1000000D01*X0Y1000000D01*X0Y0D01*G37*M02*';
    expect(interpretGerber(region, { maxRegionVertices: 3 }).geometry).toBeNull();
    expect(interpretGerber(region, { maxRegionVertices: 5 }).geometry?.areaMm2).toBe(1);
    const macro = '%FSLAX66Y66*%%MOMM*%%AMTwo*1,1,1,0,0*1,1,1,2,0*%%ADD10Two*%D10*X0Y0D03*M02*';
    expect(interpretGerber(macro, { maxMacroPrimitives: 1 }).geometry).toBeNull();
    expect(interpretGerber(macro, { maxMacroPrimitives: 2 }).geometry?.components).toBe(2);
    expect(interpretGerber(square, { maxGeometryVertices: 3 }).geometry).toBeNull();
    expect(interpretGerber(square, { maxGeometryVertices: 4 }).geometry?.areaMm2).toBe(1);
    expect(interpretGerber(square).geometry?.areaMm2).toBe(1);
    const moire = '%FSLAX66Y66*%%MOMM*%%AMRings*6,0,0,8,1,1,2,0,0,0*%%ADD10Rings*%D10*X0Y0D03*M02*';
    expect(interpretGerber(moire, { maxMoireOperations: 3 }).geometry).toBeNull();
    expect(interpretGerber(moire, { maxMoireOperations: 4 }).geometry?.holes).toBe(2);
  });

  it('permits an explicit tessellation budget above 200000 without changing the default', () => {
    const circle = {
      kind: 'circle',
      centre: { x: 0, y: 0 },
      radius: 100_000_000,
      depth: 0,
    } as const;
    expect(() => tessellate(circle)).toThrow('200000');
    const points = tessellate(circle, 0.005, 400_000);
    expect(points.length).toBeGreaterThan(200_000);
    expect(points.length).toBeLessThanOrEqual(400_000);
    expect(() => resolveExposures([], undefined, undefined, { maxVertices: 0 })).toThrow(
      'positive safe integer',
    );
  });

  it('uses the root config for actual importer, ZIP defaults and project schema limits', async () => {
    // A rebuild also compiles validators from the new policy. Keep this simulation in memory
    // so other test workers continue using the installed project's standalone validators.
    vi.doMock('../../packages/project/dist/generated/validators.cjs', async () => {
      const { projectSchemas } = await import('@gerber-studio/project/project/schema');
      const ajv = new Ajv({ strict: false, inlineRefs: false });
      return Object.fromEntries(
        Object.entries(projectSchemas).map(([name, schema]) => [name, ajv.compile(schema)]),
      );
    });
    vi.resetModules();
    vi.doMock('../../packages/project/dist/generated/gerber-config.js', () => ({
      default: {
        ...configuration,
        imports: { files: 40, bytes: 1_100_000, totalBytes: 9_000_000 },
        zip: { ...configuration.zip, entry: 1_100_000, ratio: 2000 },
        maxSourceLength: 1_100_000,
      },
    }));
    const { importFiles, importLimits, withLayers } = await import('../../apps/web/import/board');
    const { zipLimits, extractZip } = await import('../../apps/web/import/zip');
    expect(importLimits.files).toBe(40);
    expect(zipLimits.entry).toBe(1_100_000);
    const source = `G04 ${'x'.repeat(1_000_001)}*${square}`;
    const layers = await importFiles(
      [{ name: 'large.gbr', size: source.length, text: async () => source }],
      () => 'large',
    );
    expect(layers[0]?.state).toBe('ready');
    expect(extractZip(zipSync({ 'large.gbr': strToU8(source) }))[0]?.bytes.length).toBe(
      source.length,
    );
    const last = await importFiles(
      [{ name: 'last.gbr', size: square.length, text: async () => square }],
      () => 'last',
      39,
    );
    expect(last[0]?.state).toBe('ready');
    const { encodeProject, decodeProject } = await import('../../apps/web/project/codec');
    const { gerberOptions } = await import('../../apps/web/import/config');
    const reopened = await decodeProject(
      await encodeProject({
        board: withLayers(layers),
        selected: 'large',
        interpretationOptions: gerberOptions,
        viewer: { camera: { centre: { x: 0, y: 0 }, pixelsPerMm: 10 }, pins: [] },
        settings: {
          svgMode: 'artwork',
          svgUnits: 'mm',
          dxfMode: 'outlines',
          dxfUnits: 'mm',
          batchFormat: 'svg',
          arrangement: 'individual',
          pdf: {
            mode: 'outlines',
            pageSize: 'artwork',
            orientation: 'portrait',
            scale: 'actual',
            marginMm: 0,
            strokeWidthMm: 0.05,
          },
        },
      }),
    );
    expect(reopened.board.layers[0]?.source).toBe(source);
    expect(reopened.board.layers[0]?.parseResult?.diagnostics).toEqual([]);
    const saved = await encodeProject(reopened);
    // Model rebuilding with lower parser policy: canonical artwork must not hide a truncated AST.
    for (const budget of [{ maxSourceLength: source.length - 1 }, { maxCommands: 1 }]) {
      vi.resetModules();
      vi.doMock('../../packages/project/dist/generated/gerber-config.js', () => ({
        default: {
          ...configuration,
          imports: { ...configuration.imports, bytes: 1_100_000 },
          maxSourceLength: 1_100_000,
          ...budget,
        },
      }));
      const codec = await import('../../apps/web/project/codec');
      await expect(codec.decodeProject(saved)).rejects.toThrow('configured parser');
      if ('maxSourceLength' in budget)
        await expect(codec.encodeProject(reopened)).rejects.toThrow('source size');
    }
  });
});
