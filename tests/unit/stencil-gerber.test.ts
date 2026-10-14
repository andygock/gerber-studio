import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

const source = (name: string) => readFileSync(`tests/fixtures/gerber/${name}`, 'utf8');
// Existing approved physical references, not a production-generated expected replacement.
describe('Gerber replacement input', () => {
  it('retains holes and absolute millimetre coordinates', () => {
    const pattern = executeReplacementJob({
      kind: 'read',
      format: 'gbr',
      text: source('f004-clear-hole.gbr'),
    });
    if (!('entities' in pattern)) throw new Error('Missing vector pattern.');
    expect(pattern.geometry?.areaMm2).toBe(48);
    expect(pattern.geometry?.holes).toBe(1);
    expect(pattern.geometry?.boundsMm).toEqual({ min: { x: 1, y: 1 }, max: { x: 9, y: 9 } });
    expect(Object.isFrozen(pattern.geometry)).toBe(true);
  });
  it('converts inch artwork once and prevents a later DXF unit override', () => {
    const pattern = executeReplacementJob({
      kind: 'read',
      format: 'gbr',
      text: source('f006-layer-inch-circle.gbr'),
    });
    if (!('entities' in pattern)) throw new Error('Missing vector pattern.');
    expect(pattern.geometry?.areaMm2).toBeCloseTo(Math.PI * 2.54 ** 2, 8);
    expect(() =>
      executeReplacementJob({ kind: 'import', pattern, units: 'in', layers: ['Artwork'] }),
    ).toThrow('physical units');
  });
  it('uses recorded compatibility settings and exposes source warnings', () => {
    const text = `*${source('f004-clear-hole.gbr')}`;
    const pattern = executeReplacementJob({
      kind: 'read',
      format: 'gbr',
      text,
      options: { allowLegacySyntax: true },
    });
    if (!('entities' in pattern)) throw new Error('Missing vector pattern.');
    expect(pattern.diagnostics?.some((item) => item.code === 'LEGACY_SYNTAX')).toBe(true);
    expect(() =>
      executeReplacementJob({
        kind: 'read',
        format: 'gbr',
        text,
        options: { allowLegacySyntax: false },
      }),
    ).toThrow();
  });
  it('rejects incomplete, unsupported and resource-limited input before publication', () => {
    for (const text of [
      '',
      '%FSLAX26Y26*%\n%MOMM*%\n%BOGUS*%\nM02*',
      source('f004-clear-hole.gbr').replace('M02*', ''),
    ])
      expect(() => executeReplacementJob({ kind: 'read', format: 'gbr', text })).toThrow();
    expect(() =>
      executeReplacementJob({
        kind: 'read',
        format: 'gbr',
        text: source('f004-clear-hole.gbr'),
        options: { maxCommands: 1 },
      }),
    ).toThrow();
  });
});
