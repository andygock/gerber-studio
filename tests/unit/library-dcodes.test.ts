import { type GeometryDocument, resolveShapes } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { replayReplacements } from '../../apps/web/artwork/operations';
import { dcodeFingerprint, dcodeTargets, previewDcode } from '../../apps/web/library/dcodes';

const source = (body: string) => `%FSLAX26Y26*%\n%MOMM*%\n${body}\nM02*`;
it('recomputes multiple overrides when an earlier definition replacement is disabled', () => {
  const base = geometry('%ADD10R,4X2*%\n%ADD11R,4X2*%\nD10*\nX0Y0D03*\nD11*\nX10000000Y0D03*');
  const targets = dcodeTargets(base);
  const operations = targets.map((target, index) => ({
    id: `op-${index}`,
    name: 'Override',
    enabled: true,
    inputGeometry: base,
    removalMask: base,
    inserted: base,
    recipe: JSON.stringify({
      libraryPattern: rectangle(index ? 1 : 2, index ? 1 : 2),
      libraryDcode: {
        key: target.key,
        indices: target.indices,
        anchor: { x: 0, y: 0 },
        flashesOnly: false,
      },
    }),
  }));
  expect(replayReplacements(base, operations).areaMm2).toBe(5);
  expect(
    replayReplacements(
      base,
      operations.map((op, i) => ({ ...op, enabled: i !== 0 })),
    ).areaMm2,
  ).toBe(9);
  expect(replayReplacements(base, operations).sourceOperations).toBeUndefined();
});
it('fingerprints the definition rather than a file-local number', async () => {
  const a = dcodeTargets(geometry('%ADD10R,4X2*%\nD10*\nX0Y0D03*'))[0];
  const b = dcodeTargets(geometry('%ADD12R,4X2*%\nD12*\nX0Y0D03*'))[0];
  if (!a || !b) throw new Error('Missing target');
  expect(await dcodeFingerprint(a, 'source A')).toBe(await dcodeFingerprint(b, 'source B'));
});
it('carries whole-image offset and rotation into the flash placement datum', () => {
  const base = geometry('%OFA1B2*%\n%IR90*%\n%ADD10R,4X2*%\nD10*\nX3000000Y4000000D03*');
  const target = dcodeTargets(base)[0];
  if (!target) throw new Error('Missing target');
  const origin = base.sourceOperations?.[0]?.metadata.flash?.origin;
  expect(origin?.x).toBeCloseTo(-6, 10);
  expect(origin?.y).toBeCloseTo(4, 10);
  const result = previewDcode(base, rectangle(2, 1), {
    key: target.key,
    indices: target.indices,
    anchor: { x: 0, y: 0 },
    flashesOnly: false,
  });
  expect(result.geometry.boundsMm?.min.x).toBeCloseTo(-6.5, 10);
  expect(result.geometry.boundsMm?.min.y).toBeCloseTo(3, 10);
  expect(result.geometry.boundsMm?.max.x).toBeCloseTo(-5.5, 10);
  expect(result.geometry.boundsMm?.max.y).toBeCloseTo(5, 10);
});
function geometry(body: string): GeometryDocument {
  const result = interpretGerber(source(body));
  if (!result.geometry) throw new Error(JSON.stringify(result.diagnostics));
  return result.geometry;
}
const rectangle = (width: number, height: number, x = 0) =>
  resolveShapes([{ kind: 'rectangle', centre: { x, y: 0 }, width, height }]);
it('replays overlapping flashes without cutting the retained exposure', () => {
  const base = geometry('%ADD10R,4X2*%\nD10*\nX0Y0D03*\nX2000000Y0D03*');
  const target = dcodeTargets(base)[0];
  if (!target) throw new Error('Missing aperture');
  expect(base.areaMm2).toBe(12);
  const preview = previewDcode(base, rectangle(2, 2), {
    key: target.key,
    indices: target.indices.slice(0, 1),
    anchor: { x: 0, y: 0 },
    flashesOnly: false,
  });
  expect(preview.geometry.areaMm2).toBe(10);
  expect(preview.geometry.boundsMm).toEqual({ min: { x: -1, y: -1 }, max: { x: 4, y: 1 } });
});
it('preserves clear flashes and subsequent dark restoration in source order', () => {
  const base = geometry(
    '%ADD10R,8X8*%\n%ADD11R,2X2*%\n%ADD12R,2X2*%\nD10*\nX0Y0D03*\n%LPC*%\nD11*\nX0Y0D03*\n%LPD*%\nD12*\nX0Y0D03*',
  );
  const target = dcodeTargets(base).find((t) => t.aperture === 11);
  if (!target) throw new Error('Missing clear aperture');
  const result = previewDcode(base, rectangle(4, 2), {
    key: target.key,
    indices: target.indices,
    anchor: { x: 0, y: 0 },
    flashesOnly: false,
  });
  expect(result.geometry.areaMm2).toBe(60);
});
it('inherits aperture mirror/rotation/scale about the actual origin, including off-centre library material', () => {
  const base = geometry('%ADD10R,2X1*%\n%LMX*%\n%LR90*%\n%LS2*%\nD10*\nX10000000Y20000000D03*');
  const target = dcodeTargets(base)[0];
  if (!target) throw new Error('Missing aperture');
  const result = previewDcode(base, rectangle(2, 1, 2), {
    key: target.key,
    indices: target.indices,
    anchor: { x: 0, y: 0 },
    flashesOnly: false,
  });
  expect(result.geometry.areaMm2).toBeCloseTo(8, 9);
  expect(result.geometry.boundsMm?.min.x).toBeCloseTo(9, 9);
  expect(result.geometry.boundsMm?.max.x).toBeCloseTo(11, 9);
  expect(result.geometry.boundsMm?.min.y).toBeCloseTo(14, 9);
  expect(result.geometry.boundsMm?.max.y).toBeCloseTo(18, 9);
});
it('records each repeated flash origin and distinguishes D-code redefinitions', () => {
  const base = geometry(
    '%ADD10R,2X2*%\nD10*\n%SRX2Y1I10J0*%\nX0Y0D03*\n%SR*%\n%ADD10R,4X2*%\nD10*\nX20000000Y0D03*',
  );
  const targets = dcodeTargets(base),
    first = targets[0];
  if (!first) throw new Error('Missing aperture');
  expect(targets).toHaveLength(2);
  expect(first.indices.map((i) => base.sourceOperations?.[i]?.metadata.flash?.origin)).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]);
  const result = previewDcode(base, rectangle(1, 1), {
    key: first.key,
    indices: first.indices,
    anchor: { x: 0, y: 0 },
    flashesOnly: false,
  });
  expect(result.geometry.areaMm2).toBe(10);
});
it('requires explicit flashes-only admission and rejects missing/negative provenance', () => {
  const base = geometry('%ADD10C,2*%\nD10*\nX0Y0D03*\nX10000000Y0D02*\nX12000000Y0D01*');
  const target = dcodeTargets(base)[0];
  if (!target) throw new Error('Missing aperture');
  const settings = {
    key: target.key,
    indices: target.indices,
    anchor: { x: 0, y: 0 },
    flashesOnly: false,
  };
  expect(target.unsupported).toBe(1);
  expect(() => previewDcode(base, rectangle(1, 1), settings)).toThrow('flashes only');
  expect(
    previewDcode(base, rectangle(1, 1), { ...settings, flashesOnly: true }).warnings[0],
  ).toContain('remain unchanged');
  expect(() => previewDcode(rectangle(2, 2), rectangle(1, 1), settings)).toThrow('provenance');
  expect(() => previewDcode({ ...base, negativeImage: true }, rectangle(1, 1), settings)).toThrow(
    'positive-image',
  );
});
