import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolveShapes } from '@gerber-studio/geometry';
import Ajv from 'ajv';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { defaultProfileSnapshot } from '../../apps/web/artwork/stencil-analysis';
import {
  radiusInvertedHomePlateShape,
  radiusInvertedHomePlateThreeArcShape,
} from '../../apps/web/artwork/stencil-directional';
import type { StencilTemplate } from '../../apps/web/artwork/stencil-templates';
import { decodeLibrary, encodeLibrary } from '../../apps/web/library/codec';
import {
  currentRevision,
  emptyLibrary,
  libraryGeometry,
  mergeLibrary,
  searchLibrary,
  validateLibrary,
} from '../../apps/web/library/model';

const first = <T>(items: readonly T[]): T => {
  if (!items[0]) throw new Error('Missing test record');
  return items[0];
};
const sample = () => {
  const geometry = libraryGeometry(
    resolveShapes([{ kind: 'circle', centre: { x: 5, y: 4 }, radius: 1 }]),
  );
  const revision = {
    id: crypto.randomUUID(),
    name: 'Round pad',
    notes: 'Connector pin',
    tags: ['stencil'],
    geometry,
    anchor: { x: 5, y: 4 },
    created: new Date().toISOString(),
  };
  return {
    ...emptyLibrary(),
    entries: [{ id: crypto.randomUUID(), current: revision.id, revisions: [revision] }],
  };
};
describe('portable aperture library', () => {
  it('reads the independently authored frozen v1 backup and the published structural schema', async () => {
    const bytes = readFileSync('tests/fixtures/aperture-library/v1-library.gsaplib');
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      '3f3ee86f642d8303ac27113a2e612f21d75246d97b738f1f3cd8289625ce05ce',
    );
    const library = await decodeLibrary(bytes),
      entry = first(library.entries);
    expect(currentRevision(entry).geometry.areaMm2).toBeCloseTo(Math.PI, 12);
    const validate = new Ajv({ strict: false }).compile(
      JSON.parse(readFileSync('docs/aperture-library.schema.json', 'utf8')),
    );
    expect(validate(library), JSON.stringify(validate.errors)).toBe(true);
    expect((await decodeLibrary(await encodeLibrary(library))).extensions).toEqual({
      reference: { retain: true },
    });
  });
  it('round trips analytic geometry, anchors, notes and optional extensions', async () => {
    const state = { ...sample(), extensions: { future: { value: 'retained' } } };
    const restored = await decodeLibrary(await encodeLibrary(state));
    expect(restored).toEqual(state);
    expect(currentRevision(first(restored.entries)).geometry.areaMm2).toBeCloseTo(Math.PI, 12);
    expect(searchLibrary(restored.entries, 'PIN round')).toHaveLength(1);
    expect(searchLibrary(restored.entries, 'stencil')).toHaveLength(1);
    expect(searchLibrary(restored.entries, 'square')).toHaveLength(0);
  });
  it('rejects corrupt backups and incompatible capabilities before restore', async () => {
    const files = unzipSync(await encodeLibrary(sample()));
    const records = JSON.parse(new TextDecoder().decode(files['records.json']));
    records.entries = [];
    files['records.json'] = strToU8(JSON.stringify(records));
    await expect(decodeLibrary(zipSync(files))).rejects.toThrow('checksum');
    const header = JSON.parse(new TextDecoder().decode(files['manifest.json']));
    header.required.push('future-geometry');
    files['manifest.json'] = strToU8(JSON.stringify(header));
    await expect(decodeLibrary(zipSync(files))).rejects.toThrow('Unsupported');
  });
  it.each([
    { shape: radiusInvertedHomePlateShape, capability: 'stencil-radius-inverted-home-plate-v1' },
    {
      shape: radiusInvertedHomePlateShape,
      capability: 'stencil-template-facing-v1',
      facing: 'outward',
    },
    {
      shape: 'rectangle',
      capability: 'stencil-shape-reduction-first-v1',
      reductionFirstPercent: 36,
    },
    {
      shape: 'rectangle',
      capability: 'stencil-shape-target-coverage-v1',
      shapeCoverage: { percent: 50, adjust: 'keepWidth' },
    },
    {
      shape: radiusInvertedHomePlateThreeArcShape,
      capability: 'stencil-radius-inverted-home-plate-3-arcs-v1',
    },
    {
      shape: radiusInvertedHomePlateShape,
      capability: 'stencil-radius-inverted-parameters-v1',
      parameters: {
        firstShoulderPercent: 25,
        notchWidthPercent: 60,
        secondShoulderPercent: 15,
        insetPercent: 40,
      },
    },
  ] as const)('round trips $shape templates with $capability', async (test) => {
    const { shape, capability } = test;
    const library = sample();
    const entry = first(library.entries);
    const stencil: StencilTemplate = {
      version: 1,
      edit: {
        kind: 'shape',
        shape,
        widthMm: 100,
        heightMm: 100,
        radiusMm: 0,
        rotationDegrees: 0,
        anchor: 'centre',
        offset: { x: 0, y: 0 },
        ...('parameters' in test ? { radiusInverted: test.parameters } : {}),
        ...('shapeCoverage' in test ? { shapeCoverage: test.shapeCoverage } : {}),
        ...('reductionFirstPercent' in test
          ? { reductionFirstPercent: test.reductionFirstPercent }
          : {}),
      },
      ...('facing' in test ? { facing: test.facing } : {}),
      frame: { axes: 'world', angleDegrees: 0 },
      profile: defaultProfileSnapshot,
      customer: '',
      family: '',
    };
    const state = {
      ...library,
      entries: [
        {
          ...entry,
          revisions: [
            { ...first(entry.revisions), stencil, stencilBefore: first(entry.revisions).geometry },
          ],
        },
      ],
    };
    const bytes = await encodeLibrary(state);
    expect(await decodeLibrary(bytes)).toEqual(state);
    const files = unzipSync(bytes);
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']));
    manifest.required = manifest.required.filter((c: string) => c !== capability);
    files['manifest.json'] = strToU8(JSON.stringify(manifest));
    await expect(decodeLibrary(zipSync(files))).rejects.toThrow('capability flag');
  });
  it('copies conflicting identities without breaking pinned rule dependencies', () => {
    const local = sample(),
      entry = first(local.entries),
      rev = currentRevision(entry);
    const incoming = {
      ...local,
      entries: [{ ...entry, revisions: [{ ...rev, notes: 'Changed' }] }],
      rules: [
        {
          id: crypto.randomUUID(),
          name: 'Pad rule',
          notes: '',
          entryId: entry.id,
          revisionId: rev.id,
          source: rev.geometry,
          toleranceMm: 0.005,
        },
      ],
    };
    expect(mergeLibrary(local, incoming, 'skip').entries).toHaveLength(1);
    const copy = mergeLibrary(local, incoming, 'copy');
    expect(copy.entries).toHaveLength(2);
    expect(copy.rules[0]?.entryId).not.toBe(entry.id);
    expect(copy.rules[0]?.revisionId).not.toBe(rev.id);
    expect(() => validateLibrary(copy)).not.toThrow();
    expect(currentRevision(first(local.entries)).notes).toBe('Connector pin');
  });
  it('refuses inconsistent saved geometry and unsafe optional keys', () => {
    const state = sample(),
      entry = first(state.entries),
      rev = currentRevision(entry);
    expect(() =>
      validateLibrary({
        ...state,
        entries: [
          { ...entry, revisions: [{ ...rev, geometry: { ...rev.geometry, areaMm2: 99 } }] },
        ],
      }),
    ).toThrow('inconsistent');
    expect(() =>
      validateLibrary({ ...state, extensions: JSON.parse('{"__proto__":{}}') }),
    ).toThrow();
  });
});
