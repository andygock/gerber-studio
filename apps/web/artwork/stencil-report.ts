import type { GeometryDocument } from '@gerber-studio/geometry';
import type { ArtworkReplacement } from '@gerber-studio/shared';
import {
  defaultProfileSnapshot,
  type StencilAnalysis,
  type StencilAnalysisRow,
  type StencilProfileSnapshot,
  stencilMetrics,
} from './stencil-analysis';
import { checkStencil, type StencilReport } from './stencil-checks';
import { gridMeasures } from './stencil-grid';
import type { StencilManufacturingNotes } from './stencil-manufacturing';
import { type StencilModification, stencilOperands } from './stencil-modifications';
import { formatStencilMeasurement } from './stencil-report-format';
import { assignStencil, type StencilBatch } from './stencil-rules';

export interface StencilReportContext {
  readonly source: string;
  readonly layerId: string;
  readonly layerName: string;
}
export interface PortableStencilRow {
  readonly target: string;
  readonly component: string;
  readonly family: string;
  readonly assignment: string;
  readonly rule: string;
  readonly accepted: boolean;
  readonly overrides: readonly string[];
  readonly note: string;
  readonly parameters: string;
  readonly profile: StencilProfileSnapshot | null;
  readonly metrics: StencilAnalysisRow | null;
}
export interface PortableStencilReport {
  readonly version: 1;
  readonly revision: string;
  readonly created: string;
  readonly context: StencilReportContext;
  readonly beforeAreaMm2: number;
  readonly afterAreaMm2: number;
  readonly complete: boolean;
  readonly rows: readonly PortableStencilRow[];
  readonly checks: readonly {
    readonly profile: StencilProfileSnapshot;
    readonly before: StencilReport;
    readonly after: StencilReport;
  }[];
  readonly skipped: readonly string[];
  readonly gap: ReturnType<typeof gridMeasures>;
  readonly minimumTargetCentreDistanceMm: number | null;
  readonly manufacturing: StencilManufacturingNotes | null;
}
function parameters(r: StencilModification): string {
  const edit =
    r.edit.kind === 'shape'
      ? {
          ...r.edit,
          pattern: r.edit.pattern
            ? { embeddedAreaMm2: r.edit.pattern.areaMm2, boundsMm: r.edit.pattern.boundsMm }
            : undefined,
        }
      : r.edit;
  return JSON.stringify({ edit, frame: r.frame, directions: r.directions, preset: r.preset });
}
// Report IDs describe this exact preview revision. Target operand metrics are separate from full-layer
// Boolean material/checks: overlapping source flashes cannot be assigned unique resolved boundaries.
export function portableStencilReport(
  current: GeometryDocument,
  after: GeometryDocument,
  op: Pick<ArtworkReplacement<GeometryDocument>, 'inputGeometry' | 'recipe'>,
  context: StencilReportContext,
  analysis?: StencilAnalysis,
  cachedOperands?: ReturnType<typeof stencilOperands>,
): PortableStencilReport {
  const payload = JSON.parse(op.recipe) as {
    stencil?: StencilModification;
    stencilBatch?: StencilBatch;
  };
  const single = payload.stencil,
    batch = payload.stencilBatch;
  if (!single && !batch) throw new Error('This operation has no stencil report recipe.');
  const assignments = batch ? assignStencil(op.inputGeometry, batch.setup) : [];
  const recipes = single
    ? [single]
    : assignments
        .filter((r) => batch?.accepted.includes(r.target))
        .flatMap((r) => (r.recipe ? [r.recipe] : []));
  // Feedback-only updates reuse the exact preview operands; profile edits cannot change physical material.
  const operands = cachedOperands ?? recipes.flatMap((r) => stencilOperands(op.inputGeometry, r));
  const metric = (id: string, recipe: StencilModification): StencilAnalysisRow | null => {
    const existing = analysis?.rows.find((r) => r.target === id);
    if (existing) return existing;
    const row = operands.find((r) => r.id === id);
    if (!row) return null;
    const profile = recipe.profile ?? defaultProfileSnapshot,
      copper = recipe.copper?.find((c) => c.target === id);
    return {
      target: id,
      before: stencilMetrics(row.input, profile),
      after: stencilMetrics(row.output, profile),
      originalCoveragePercent: (100 * row.output.areaMm2) / row.input.areaMm2,
      copperCoveragePercent: copper ? (100 * row.output.areaMm2) / copper.geometry.areaMm2 : null,
      copperLabel: copper ? `${copper.layerName} / ${copper.itemId}` : null,
    };
  };
  const rows: PortableStencilRow[] = single
    ? single.targets.map((target) => ({
        target,
        component: '',
        family: '',
        assignment: 'manual',
        rule: single.preset
          ? `${single.preset.name} / ${single.preset.revisionId}`
          : 'Explicit modification v1',
        accepted: true,
        overrides: [],
        note: 'Target operand; component identity unavailable.',
        parameters: parameters(single),
        profile: single.profile ?? defaultProfileSnapshot,
        metrics: metric(target, single),
      }))
    : assignments.map((a) => {
        const rule = batch?.setup.rules.find((r) => r.id === a.rule),
          accepted = !!batch?.accepted.includes(a.target);
        return {
          target: a.target,
          component: a.component,
          family: a.family,
          assignment: a.status,
          rule: rule ? `${rule.name} / ${rule.id} r${rule.revision}` : 'unassigned',
          accepted,
          overrides: a.overrides,
          note: a.note,
          parameters: a.recipe ? parameters(a.recipe) : '',
          profile: a.recipe?.profile ?? null,
          metrics: accepted && a.recipe ? metric(a.target, a.recipe) : null,
        };
      });
  const profiles = [
    ...new Map(
      recipes.map((r) => {
        const p = r.profile ?? defaultProfileSnapshot;
        return [JSON.stringify(p), p] as const;
      }),
    ).values(),
  ];
  const checks = analysis
    ? [{ profile: analysis.profile, before: analysis.beforeChecks, after: analysis.afterChecks }]
    : profiles.slice(0, 8).map((profile) => ({
        profile,
        before: checkStencil(current, profile.limits, 200000),
        after: checkStencil(after, profile.limits, 200000),
      }));
  const gap = analysis?.gaps ?? gridMeasures(after),
    skipped = [
      ...(analysis?.skipped ?? []),
      (single?.mode ?? batch?.setup.mode) === 'flashes'
        ? `Target scope: source D03 flashes; ${op.inputGeometry.sourceOperations?.filter((o) => !o.metadata.flash).length ?? 0} draw/block/region operands excluded from target assignment.`
        : 'Target scope: complete connected resolved openings, including owned holes.',
      'Uniform foil model only; step regions and wall taper are notes, not encoded/calculated.',
      'Component pitch unavailable; target-centre distance is a geometric observation, not inferred pin pitch.',
      'Full-layer findings use resolved IDs; no unique attribution to overlapping source operands.',
    ];
  if (batch && !batch.accepted.length)
    skipped.push(
      'Assignment-only dry-run: no geometry preview. Accepted flags and target metrics are not established until Preview accepted rule batch.',
    );
  if (profiles.length > 8)
    skipped.push('Whole-layer checks limited to first eight distinct profiles.');
  if (rows.some((r) => !r.accepted))
    skipped.push(
      'Some rule targets are unassigned, conflicted, ineligible or explicitly excluded; their metrics were not evaluated.',
    );
  if (rows.some((r) => r.metrics?.copperCoveragePercent === null))
    skipped.push('Copper coverage unavailable for unpaired targets.');
  if (
    rows.some(
      (r) =>
        r.metrics &&
        (r.metrics.before.aspectRatio === null || r.metrics.after.aspectRatio === null),
    )
  )
    skipped.push('Aspect ratio unavailable for unsupported/non-regular targets.');
  if (profiles.some((p) => !p.limits.blank))
    skipped.push('Blank-edge checks skipped for profiles without a blank.');
  const centres = operands.flatMap((r) =>
    r.input.boundsMm
      ? [
          {
            x: (r.input.boundsMm.min.x + r.input.boundsMm.max.x) / 2,
            y: (r.input.boundsMm.min.y + r.input.boundsMm.max.y) / 2,
          },
        ]
      : [],
  );
  let distance = Infinity;
  for (let i = 0; i < centres.length; i++)
    for (let j = i + 1; j < centres.length; j++) {
      const a = centres[i],
        b = centres[j];
      if (a && b) distance = Math.min(distance, Math.hypot(a.x - b.x, a.y - b.y));
    }
  return structuredClone({
    version: 1,
    revision: analysis?.revision ?? crypto.randomUUID(),
    created: new Date().toISOString(),
    context,
    beforeAreaMm2: current.areaMm2,
    afterAreaMm2: after.areaMm2,
    complete:
      profiles.length <= 8 &&
      gap.complete &&
      checks.every((c) => c.before.complete && c.after.complete) &&
      rows.every((r) => r.accepted && r.metrics?.before.release && r.metrics.after.release),
    rows,
    checks,
    skipped: [...new Set(skipped)],
    gap,
    minimumTargetCentreDistanceMm: Number.isFinite(distance) ? distance : null,
    manufacturing: single?.manufacturing ?? batch?.manufacturing ?? null,
  });
}
// Quote every field and neutralise spreadsheet formula prefixes, including leading whitespace/control.
export function csvField(value: string | number | boolean | null | undefined): string {
  let text = value === null || value === undefined ? 'unavailable' : String(value);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: formula detection must include invisible leading control bytes.
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
export function reportLines(report: PortableStencilReport, project: string): string[] {
  return [
    `Project: ${project || 'Current workspace (unspecified filename)'}`,
    `Source: ${report.context.source}; layer ${report.context.layerName} [${report.context.layerId}]`,
    `Geometry/report revision: ${report.revision}; created ${report.created}; recipe schema v1`,
    `Units: mm, mm2, mm3; world Y-up; ratios dimensionless. ${report.complete ? 'Bounded evaluated scope complete' : 'INCOMPLETE / UNAVAILABLE SCOPE'}`,
    `Whole-layer opening area: ${formatStencilMeasurement(report.beforeAreaMm2)} -> ${formatStencilMeasurement(report.afterAreaMm2)} mm2`,
    `Minimum inter-opening gap: ${formatStencilMeasurement(report.gap.minimumGapMm)} mm; bounded gap check complete: ${report.gap.complete}`,
    `Minimum reviewed target-centre distance: ${formatStencilMeasurement(report.minimumTargetCentreDistanceMm)} mm (not component pin pitch).`,
    `Step-region notes: ${report.manufacturing?.stepRegions || 'none'}`,
    `Wall-taper notes: ${report.manufacturing?.wallTaper || 'none'}`,
    ...report.skipped.map((n) => `Skipped/limit: ${n}`),
    ...report.checks.flatMap((c) => [
      `Profile ${c.profile.name} r${c.profile.revision}: ${JSON.stringify(c.profile.limits)}`,
      `Before findings ${c.before.findings.length}; after findings ${c.after.findings.length}; ${c.after.note}`,
      ...c.after.findings.map(
        (f) =>
          `Layer finding ${f.kind} ${f.ids.join(',')}: ${f.message}; value ${formatStencilMeasurement(f.value)}, limit ${formatStencilMeasurement(f.limit)}, uncertainty +/-${formatStencilMeasurement(f.uncertainty)}; ${f.severity}`,
      ),
    ]),
    'Area ratio includes owned hole walls. Nominal volume does not predict transferred paste. No process certification.',
    ...report.rows.flatMap((r) => {
      const m = r.metrics;
      return [
        '',
        `Target ${r.target} | ${r.assignment} | accepted ${r.accepted} | ${r.component || 'component unavailable'} / ${r.family || 'package unavailable'}`,
        `Rule: ${r.rule}; overrides: ${r.overrides.join(', ') || 'none'}; ${r.note}`,
        `Parameters: ${r.parameters || 'unavailable'}`,
        `Profile: ${r.profile ? `${r.profile.name} r${r.profile.revision}; ${JSON.stringify(r.profile.limits)}` : 'unavailable'}`,
        ...(m
          ? [
              `Area ${formatStencilMeasurement(m.before.areaMm2)} -> ${formatStencilMeasurement(m.after.areaMm2)} mm2; perimeter ${formatStencilMeasurement(m.before.perimeterMm)} -> ${formatStencilMeasurement(m.after.perimeterMm)} mm; nominal volume ${formatStencilMeasurement(m.before.volumeMm3)} -> ${formatStencilMeasurement(m.after.volumeMm3)} mm3`,
              `Aggregate area ratio ${formatStencilMeasurement(m.before.aggregateAreaRatio)} -> ${formatStencilMeasurement(m.after.aggregateAreaRatio)}; minimum opening ratio ${formatStencilMeasurement(m.after.release?.minimumAreaRatio)}; aspect ${formatStencilMeasurement(m.after.aspectRatio)}`,
              `Release ${m.before.status} -> ${m.after.status}; ${m.after.note}; ${m.after.aspectDefinition}`,
              `Coverage original ${formatStencilMeasurement(m.originalCoveragePercent)}%; copper ${formatStencilMeasurement(m.copperCoveragePercent)}%; reference ${m.copperLabel ?? 'unavailable'}`,
            ]
          : ['Target metrics unavailable / excluded.']),
      ];
    }),
  ];
}
export function stencilReportCsv(report: PortableStencilReport, project: string): Uint8Array {
  const header = [
    'record',
    'project',
    'source',
    'layer',
    'revision',
    'created',
    'complete',
    'target',
    'component',
    'package',
    'assignment',
    'accepted',
    'rule',
    'overrides',
    'parameters',
    'profile',
    'before_area_mm2',
    'after_area_mm2',
    'before_perimeter_mm',
    'after_perimeter_mm',
    'before_nominal_volume_mm3',
    'after_nominal_volume_mm3',
    'before_area_ratio',
    'after_area_ratio',
    'after_min_opening_ratio',
    'after_aspect',
    'before_status',
    'after_status',
    'original_coverage_percent',
    'copper_coverage_percent',
    'copper_reference',
    'note',
  ];
  const meta = [
    project,
    report.context.source,
    report.context.layerName,
    report.revision,
    report.created,
    report.complete,
  ];
  const rows: unknown[][] = [
    header,
    ...report.rows.map((r) => {
      const m = r.metrics;
      return [
        'target',
        ...meta,
        r.target,
        r.component,
        r.family,
        r.assignment,
        r.accepted,
        r.rule,
        r.overrides.join('; '),
        r.parameters,
        r.profile ? JSON.stringify(r.profile) : null,
        formatStencilMeasurement(m?.before.areaMm2),
        formatStencilMeasurement(m?.after.areaMm2),
        formatStencilMeasurement(m?.before.perimeterMm),
        formatStencilMeasurement(m?.after.perimeterMm),
        formatStencilMeasurement(m?.before.volumeMm3),
        formatStencilMeasurement(m?.after.volumeMm3),
        formatStencilMeasurement(m?.before.aggregateAreaRatio),
        formatStencilMeasurement(m?.after.aggregateAreaRatio),
        formatStencilMeasurement(m?.after.release?.minimumAreaRatio),
        formatStencilMeasurement(m?.after.aspectRatio),
        m?.before.status,
        m?.after.status,
        formatStencilMeasurement(m?.originalCoveragePercent),
        formatStencilMeasurement(m?.copperCoveragePercent),
        m?.copperLabel,
        r.note,
      ];
    }),
    ...reportLines({ ...report, rows: [] }, project).map((note) => {
      const row: Array<string | number | boolean | null> = Array(header.length).fill(null);
      row[0] = 'scope';
      row[31] = note;
      return row;
    }),
  ];
  return new TextEncoder().encode(
    '\ufeff' +
      rows
        .map((row) =>
          row.map((v) => csvField(v as string | number | boolean | null | undefined)).join(','),
        )
        .join('\r\n') +
      '\r\n',
  );
}
