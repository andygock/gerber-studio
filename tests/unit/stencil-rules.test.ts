import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { replayReplacements } from '../../apps/web/artwork/operations';
import { defaultProfileSnapshot } from '../../apps/web/artwork/stencil-analysis';
import {
  assignStencil,
  attributeAssignments,
  makeStencilBatch,
  type StencilSetup,
  validateStencilBatch,
} from '../../apps/web/artwork/stencil-rules';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

const input = interpretGerber(
  '%FSLAX24Y24*%%MOMM*%%ADD10R,4X2*%D10*%TO.C,U1*%X000000Y000000D03*%TO.C,U2*%X060000Y000000D03*M02*',
).geometry;
if (!input) throw new Error('Missing source reference');
const template = (reductionPercent: number) => ({
  version: 1 as const,
  edit: { kind: 'area' as const, reductionPercent },
  frame: { axes: 'local' as const, angleDegrees: 0 },
  profile: defaultProfileSnapshot,
  customer: '',
  family: '',
});
const assignments = attributeAssignments(input).map((a) => ({
  ...a,
  family: a.component === 'U1' ? 'QFN' : 'SOT',
}));
const setup: StencilSetup = {
  version: 1,
  mode: 'flashes',
  assignments,
  rules: [
    {
      id: 'a',
      revision: 1,
      kind: 'package',
      value: 'QFN',
      name: 'QFN reduction',
      template: template(10),
    },
    {
      id: 'b',
      revision: 1,
      kind: 'package',
      value: 'SOT',
      name: 'SOT reduction',
      template: template(50),
    },
  ],
};
it('uses supplied component evidence to give shared-D-code occurrences different recipes atomically', () => {
  expect(assignments.map((a) => a.component)).toEqual(['U1', 'U2']);
  expect(assignStencil(input, setup).map((r) => r.status)).toEqual(['ready', 'ready']);
  const op = makeStencilBatch(input, { version: 1, setup, accepted: ['0', '1'] }, 'batch');
  expect(replayReplacements(input, [op]).areaMm2).toBeCloseTo(11.2, 8);
  expect(replayReplacements(input, [{ ...op, enabled: false }]).areaMm2).toBe(16);
  const result = executeReplacementJob({
    kind: 'stencilBatch',
    current: input,
    input,
    baseline: input,
    operations: [],
    batch: { version: 1, setup, accepted: ['0', '1'] },
    adjustId: null,
  });
  expect('geometry' in result && result.geometry?.areaMm2).toBeCloseTo(11.2, 8);
});
it('reports ties and overlapping groups, preserves unassigned targets and rejects them from acceptance', () => {
  const tie = {
    ...setup,
    rules: [...setup.rules, { ...setup.rules[0], id: 'tie' }],
  } as StencilSetup;
  expect(assignStencil(input, tie)[0]?.status).toBe('conflict');
  expect(() => validateStencilBatch({ version: 1, setup: tie, accepted: ['0'] }, input)).toThrow(
    'conflict',
  );
  const overlap = {
    ...setup,
    assignments: [...assignments, { ...assignments[0], id: 'overlap' }],
  } as StencilSetup;
  expect(assignStencil(input, overlap)[0]?.status).toBe('conflict');
  expect(
    assignStencil(input, { ...setup, assignments: [] }).every((r) => r.status === 'unassigned'),
  ).toBe(true);
});
it('applies deterministic explicit overrides and refuses unknown matching evidence or oversized acceptance', () => {
  const override = {
    id: 'override',
    revision: 2,
    kind: 'occurrence' as const,
    value: '0',
    name: 'Exact occurrence',
    template: template(20),
  };
  const row = assignStencil(input, { ...setup, rules: [...setup.rules, override] })[0];
  expect(row?.rule).toBe('override');
  expect(row?.overrides).toEqual(['QFN reduction']);
  expect(() =>
    assignStencil(input, {
      ...setup,
      rules: [{ ...override, kind: 'geometry', candidates: ['0'] }],
    }),
  ).toThrow('evidence');
  expect(() => validateStencilBatch({ version: 1, setup, accepted: ['0', '0'] }, input)).toThrow(
    'unique',
  );
});
