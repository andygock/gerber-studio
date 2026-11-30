import { exportTextReport } from '@gerber-studio/exporter-pdf';
import { resolveExposures } from '@gerber-studio/geometry';
import { PDFDocument } from 'pdf-lib';
import { expect, it } from 'vitest';
import { replayReplacements } from '../../apps/web/artwork/operations';
import { defaultProfileSnapshot } from '../../apps/web/artwork/stencil-analysis';
import type { StencilModificationPreview } from '../../apps/web/artwork/stencil-modifications';
import { makeStencilOperation } from '../../apps/web/artwork/stencil-modifications';
import {
  csvField,
  portableStencilReport,
  reportLines,
  stencilReportCsv,
} from '../../apps/web/artwork/stencil-report';
import { makeStencilBatch } from '../../apps/web/artwork/stencil-rules';

const input = resolveExposures([
    { polarity: 'dark', shape: { kind: 'rectangle', width: 4, height: 2, centre: { x: 0, y: 0 } } },
  ]),
  target = 'item-0';

// IDs come from the canonical selector; the dimensions/nominal values are independent elementary maths.
import { selectionItems } from '@gerber-studio/geometry';

const id = selectionItems(input)[0]?.id ?? target;
const recipe = {
  version: 1 as const,
  mode: 'resolved' as const,
  targets: [id],
  edit: { kind: 'area' as const, reductionPercent: 10 },
  profile: defaultProfileSnapshot,
  flashesOnly: true,
  manufacturing: {
    stepRegions: '0.12 mm region; recorded only',
    wallTaper: 'Review with fabricator',
  },
};
const op = makeStencilOperation(input, recipe, 'Reduction', 'one'),
  after = replayReplacements(input, [op]);
const report = portableStencilReport(input, after, op, {
  source: '=FORMULA(1)',
  layerName: 'Paste',
  layerId: 'layer-1',
});
it('snapshots physical metrics, thresholds, uncertainty and manufacturing limits without live dependencies', () => {
  expect(report.rows[0]?.metrics?.after.areaMm2).toBeCloseTo(7.2, 9);
  expect(report.rows[0]?.metrics?.after.volumeMm3).toBeCloseTo(0.9144, 9);
  expect(report.manufacturing?.stepRegions).toContain('recorded only');
  expect(report.skipped.join(' ')).toContain('Uniform foil');
  expect(report.checks[0]?.profile).toEqual(defaultProfileSnapshot);
  const text = new TextDecoder().decode(stencilReportCsv(report, 'Board "A"'));
  expect(text).toContain('"\'\u003dFORMULA(1)"');
  expect(text).toContain('Board ""A""');
  expect(text).toContain('after_nominal_volume_mm3');
  expect(csvField('\t-1+2')).toBe('"\'\t-1+2"');
  expect(csvField('R1, R2')).toBe('"R1, R2"');
});
it('rounds PDF and CSV measurements while preserving findings and small uncertainty', () => {
  const finding = {
    kind: 'opening' as const,
    ids: [id],
    point: { x: 0, y: 0 },
    value: 0.134999999999998,
    limit: 0.2,
    uncertainty: 0.000000000234567,
    severity: 'warning' as const,
    message: 'Opening width below limit',
  };
  const snapshot = {
    ...report,
    checks: report.checks.map((check) => ({
      ...check,
      after: { ...check.after, findings: [finding] },
    })),
  };
  const printable = reportLines(snapshot, 'Board').join('\n');
  const csv = new TextDecoder().decode(stencilReportCsv(snapshot, 'Board'));
  const comparison = 'value 0.135, limit 0.2, uncertainty +/-0.0000000002346; warning';
  expect(printable).toContain(comparison);
  expect(csv).toContain(comparison);
  expect(printable).toContain('perimeter 12 -> 11.38 mm');
  expect(csv).toContain('"7.2","12","11.38"');
  expect(snapshot.checks[0]?.after.findings[0]?.value).toBe(0.134999999999998);
});
it('retains missing assignments in portable batch reports and marks their scope incomplete', () => {
  const board = resolveExposures([
    { polarity: 'dark', shape: { kind: 'rectangle', width: 4, height: 2, centre: { x: 0, y: 0 } } },
    { polarity: 'dark', shape: { kind: 'rectangle', width: 4, height: 2, centre: { x: 6, y: 0 } } },
  ]);
  const firstId = selectionItems(board)[0]?.id ?? '';
  const setup = {
    version: 1 as const,
    mode: 'resolved' as const,
    assignments: [],
    rules: [
      {
        id: 'rule',
        revision: 1,
        kind: 'occurrence' as const,
        value: firstId,
        name: 'Selected',
        template: {
          version: 1 as const,
          edit: recipe.edit,
          frame: { axes: 'world' as const, angleDegrees: 0 },
          profile: defaultProfileSnapshot,
          customer: '',
          family: '',
        },
      },
    ],
  };
  const batch = makeStencilBatch(board, { version: 1, setup, accepted: [firstId] }, 'batch');
  expect(
    portableStencilReport(board, replayReplacements(board, [batch]), batch, report.context).rows[0]
      ?.assignment,
  ).toBe('ready');
  const batchReport = portableStencilReport(
    board,
    replayReplacements(board, [batch]),
    batch,
    report.context,
  );
  expect(batchReport.rows[1]?.assignment).toBe('unassigned');
  expect(batchReport.rows[1]?.metrics).toBeNull();
  expect(batchReport.complete).toBe(false);
});
it('paginates printable reports and bounds unsupported resources', async () => {
  const bytes = await exportTextReport('Stencil report', reportLines(report, 'Board A'));
  expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
  const long = await exportTextReport(
    'Multi-page',
    Array.from({ length: 180 }, (_, i) => `Row ${i}: reviewed geometry and profile snapshot`),
  );
  expect((await PDFDocument.load(long)).getPageCount()).toBeGreaterThan(2);
  await expect(exportTextReport('Oversized', ['x'.repeat(2000001)])).rejects.toThrow('resource');
});

// Profile feedback must preserve every physical document and refuse a mismatched material recipe.
it('reanalyses a matching cached preview without replaying its geometry', async () => {
  const { executeReplacementJob } = await import('../../apps/web/workers/replacement');
  const preview = executeReplacementJob({
    kind: 'stencilModification',
    current: input,
    input,
    baseline: input,
    operations: [],
    recipe,
    adjustId: null,
  }) as StencilModificationPreview;
  const updated = {
    ...recipe,
    profile: {
      ...defaultProfileSnapshot,
      revision: 2,
      limits: { ...defaultProfileSnapshot.limits, thicknessMm: 0.2 },
    },
  };
  const feedback = executeReplacementJob({
    kind: 'stencilFeedback',
    current: input,
    preview,
    recipe: updated,
    reportContext: report.context,
  }) as StencilModificationPreview;
  expect(feedback.geometry).toBe(preview.geometry);
  expect(feedback.targetRows).toBe(preview.targetRows);
  expect(feedback.analysis?.rows[0]?.after.volumeMm3).toBeCloseTo(1.44, 9);
  expect(() =>
    executeReplacementJob({
      kind: 'stencilFeedback',
      current: input,
      preview,
      recipe: { ...updated, edit: { kind: 'area', reductionPercent: 20 } },
      reportContext: report.context,
    }),
  ).toThrow('does not match');
});
