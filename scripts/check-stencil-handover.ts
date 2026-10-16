// Produce representative canonical exports and portable snapshots for unrelated readers; this script
// never establishes reference truth. Expected grid mathematics is frozen in stencil-grid/manifest.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportPdfLayers, exportTextReport } from '@gerber-studio/exporter-pdf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { defaultProfileSnapshot } from '../apps/web/artwork/stencil-analysis';
import { defaultGrid } from '../apps/web/artwork/stencil-grid';
import type { StencilModificationPreview } from '../apps/web/artwork/stencil-modifications';
import { reportLines, stencilReportCsv } from '../apps/web/artwork/stencil-report';
import { exportBatch } from '../apps/web/export/batch';
import { exportGerberLayers } from '../apps/web/export/gerber';
import { executeReplacementJob } from '../apps/web/workers/replacement';

const dir = 'artifacts/stencil-handover';
mkdirSync(dir, { recursive: true });
const paste =
    '%FSLAX24Y24*%%MOMM*%%ADD10R,12X8*%D10*%TO.C,U1*%X000000Y000000D03*%TO.C,U2*%X200000Y000000D03*M02*',
  copper = paste.replace('12X8', '12X10');
writeFileSync(`${dir}/paste.gbr`, paste);
writeFileSync(`${dir}/copper.gbr`, copper);
const input = interpretGerber(paste).geometry,
  reference = interpretGerber(copper).geometry;
if (!input || !reference) throw new Error('Missing reference geometry');
const result = executeReplacementJob({
  kind: 'stencilModification',
  current: input,
  input,
  baseline: input,
  operations: [],
  adjustId: null,
  reportContext: { source: 'paste.gbr', layerId: 'paste', layerName: 'Paste' },
  recipe: {
    version: 1,
    mode: 'flashes',
    targets: ['0'],
    flashesOnly: true,
    edit: defaultGrid,
    frame: { axes: 'local', angleDegrees: 0 },
    profile: defaultProfileSnapshot,
    manufacturing: {
      stepRegions: 'Review 0.12 mm region separately; recorded only.',
      wallTaper: 'No tapered-wall model.',
    },
  },
}) as StencilModificationPreview;
if (!result.report) throw new Error('Missing report');
writeFileSync(`${dir}/report.json`, JSON.stringify(result.report, null, 2));
writeFileSync(`${dir}/report.csv`, stencilReportCsv(result.report, 'Reference board'));
writeFileSync(
  `${dir}/report.pdf`,
  await exportTextReport(
    'Stencil modification report',
    reportLines(result.report, 'Reference board'),
  ),
);
for (const units of ['mm', 'in'] as const)
  writeFileSync(`${dir}/modified-${units}.dxf`, exportDxf(result.geometry, { units }));
writeFileSync(`${dir}/modified.svg`, exportSvg(result.geometry));
const layer = {
    parseResult: null,
    boundsMm: result.geometry.boundsMm,
    id: 'paste',
    sourceName: 'paste.gbr',
    displayName: 'Paste',
    geometry: result.geometry,
    visible: true,
    colour: '#ffffff',
    opacity: 1,
    state: 'ready' as const,
    diagnostics: [],
    source: paste,
    sourceUnits: 'mm' as const,
    attributes: {},
    artworkReplacements: [result.operation],
  },
  other = {
    ...layer,
    id: 'copper',
    sourceName: 'copper.gbr',
    displayName: 'Copper',
    geometry: reference,
  };
writeFileSync(`${dir}/modified.gbr`, exportGerberLayers([layer]));
writeFileSync(
  `${dir}/artwork.pdf`,
  await exportPdfLayers([layer], { pageSize: 'artwork', scale: 'actual' }),
);
for (const format of ['dxf', 'svg', 'gbr', 'pdf'] as const)
  writeFileSync(
    `${dir}/layers-${format}.zip`,
    await exportBatch([layer, other], {
      format,
      arrangement: 'individual',
      svg: { units: 'mm' },
      dxf: { units: 'mm' },
      pdf: { pageSize: 'artwork', scale: 'actual' },
    }),
  );
console.log('PASS: canonical report/artwork and separate layer ZIP snapshots generated.');
