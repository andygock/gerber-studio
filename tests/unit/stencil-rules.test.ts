import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { replayReplacements } from '../../apps/web/artwork/operations';
import { defaultProfileSnapshot } from '../../apps/web/artwork/stencil-analysis';
import { stencilOperands } from '../../apps/web/artwork/stencil-modifications';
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

it('reports an entirely unassigned dry-run without admitting an empty artwork transaction', () => {
  const result = executeReplacementJob({
    kind: 'stencilAssignments',
    current: input,
    input,
    setup: { ...setup, rules: [] },
    reportContext: { source: 'plain.gbr', layerId: 'paste', layerName: 'Paste' },
  });
  if (!('assignmentRows' in result)) throw new Error('Expected assignment report');
  expect(result.assignmentRows.every((r) => r.status === 'unassigned')).toBe(true);
  expect(result.report.complete).toBe(false);
  expect(result.report.rows).toHaveLength(2);
});

it('uses reviewed world body axes for resolved local sizing without guessing match orientation', () => {
  // Independent quarter-turn reference: a local4×2 pad is world2×4. Retain local X50%:
  // result must be world2×2 (area4), rather than incorrectly halving world X to1×4.
  const board = resolveExposures([
      {
        polarity: 'dark',
        shape: { kind: 'rectangle', width: 2, height: 4, centre: { x: 0, y: 0 } },
      },
    ]),
    id = selectionItems(board)[0]?.id ?? '';
  const config: StencilSetup = {
    version: 1,
    mode: 'resolved',
    assignments: [
      {
        id: 'body',
        targets: [id],
        component: 'R1',
        family: 'Resistor',
        axisDegrees: 90,
        worldDegrees: 90,
        reviewed: true,
        evidence: 'Independent quarter-turn rectangle reference',
      },
    ],
    rules: [
      {
        id: 'local',
        revision: 1,
        kind: 'component',
        value: 'R1',
        name: 'Local width reduction',
        template: {
          ...template(0),
          edit: { kind: 'dimensions', widthPercent: 50, heightPercent: 100 },
        },
      },
    ],
  };
  const row = assignStencil(board, config)[0];
  if (!row?.recipe) throw new Error('Missing assignment recipe');
  const g = stencilOperands(board, row.recipe)[0]?.output;
  expect(g?.boundsMm?.max.x).toBeCloseTo(1, 8);
  expect(g?.boundsMm?.max.y).toBeCloseTo(1, 8);
  expect(g?.areaMm2).toBeCloseTo(4, 8);
});
