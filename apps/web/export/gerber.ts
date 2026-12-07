import {
  bulgeArc,
  type Contour,
  contourArea,
  contourBounds,
  type GeometryDocument,
  reverseVertices,
  shapeContours,
  type Vertex,
} from '@gerber-studio/geometry';
import {
  attributeIssue,
  interpretGerber,
  isMixedDrawingDiagnostic,
} from '@gerber-studio/gerber-interpreter';
import type { GerberDiagnostic } from '@gerber-studio/gerber-parser';
import type { PointMm } from '@gerber-studio/shared';
import {
  gerberAnchors,
  gerberBoundaryKey,
  gerberPadCentre,
  gerberPadHoles,
} from '../artwork/gerber-anchors';
import { combineArtwork, transformGeometry } from '../artwork/replacement';
import { hasGerberArtwork } from './gerber-eligibility';
import { gerberNotchedRectangle } from './gerber-notches';

export type GerberProfile = 'x1' | 'x2';
function stripAttributes(
  source: string,
  commands: ReturnType<typeof interpretGerber>['parseResult']['commands'],
  keep: (name: string) => boolean = () => false,
  plotOffset?: number,
): string | undefined {
  const parts: string[] = [];
  let cursor = 0;
  for (const command of commands) {
    if (command.span.startOffset === plotOffset) {
      parts.push(source.slice(cursor, plotOffset), 'G01*');
      cursor = plotOffset;
    }
    if (command.kind !== 'parameter') continue;
    const parameter = command.parameter;
    if (
      (parameter.code !== 'TF' &&
        parameter.code !== 'TA' &&
        parameter.code !== 'TO' &&
        parameter.code !== 'TD') ||
      keep(parameter.name)
    )
      continue;
    if (
      command.span.startOffset !== command.blockSpan.startOffset ||
      command.span.endOffset !== command.blockSpan.endOffset
    )
      return;
    parts.push(source.slice(cursor, command.span.startOffset));
    cursor = command.span.endOffset;
  }
  return parts.join('') + source.slice(cursor);
}

function attributeCommands(
  scope: 'TF' | 'TA' | 'TO',
  attributes: Readonly<Record<string, readonly string[]>> = {},
) {
  return Object.entries(attributes).flatMap(([name, fields]) => {
    if (!/^\.?[A-Za-z_$][A-Za-z_0-9]*$/.test(name))
      throw new Error('Invalid Gerber attribute name.');
    if (attributeIssue(scope, name, fields)) return [];
    const escaped = fields.map((field) =>
      [...field]
        .map((char) => {
          const code = char.charCodeAt(0);
          return code < 32 || code === 127 || '%*,\\'.includes(char)
            ? '\\u' + code.toString(16).padStart(4, '0')
            : char;
        })
        .join(''),
    );
    return '%' + scope + [name, ...escaped].join(',') + '*%';
  });
}

const isRedundancyWarning = ({ severity, code }: GerberDiagnostic): boolean =>
  severity === 'warning' && (code === 'REDUNDANT_FLASH' || code === 'REDUNDANT_DRAW');

const canReplayDiagnostic = (d: GerberDiagnostic): boolean =>
  isRedundancyWarning(d) ||
  isMixedDrawingDiagnostic(d) ||
  (d.severity === 'warning' &&
    (d.code === 'POSSIBLE_PAINTED_PAD' ||
      d.code === 'POSSIBLE_PAINTED_POUR' ||
      d.code === 'POSSIBLE_SLICED_POUR'));

function invalidProducer(commands: ReturnType<typeof interpretGerber>['parseResult']['commands']) {
  return commands.find(
    (command) =>
      command.kind === 'parameter' &&
      command.parameter.code === 'TF' &&
      command.parameter.name === '.GenerationSoftware' &&
      attributeIssue('TF', command.parameter.name, command.parameter.fields),
  );
}

function isRemovableSourceDiagnostic(
  d: GerberDiagnostic,
  producer: ReturnType<typeof invalidProducer>,
) {
  return (
    d.code === 'CHECKSUM_MISMATCH' ||
    (d.code === 'ATTRIBUTE_SEMANTICS' &&
      producer !== undefined &&
      d.span?.startOffset === producer.span.startOffset)
  );
}

function undefinedPlotOffset(result: ReturnType<typeof interpretGerber>) {
  return result.diagnostics.find(({ code }) => code === 'UNDEFINED_PLOT_STATE')?.span?.startOffset;
}

function correctedReplay(
  source: string,
  profile: GerberProfile,
  strict: ReturnType<typeof interpretGerber>,
) {
  const plotOffset = undefinedPlotOffset(strict);
  const original =
    plotOffset === undefined ? strict : interpretGerber(source, { skipUnknownCommands: false });
  const commands = original.parseResult.commands;
  const producer = invalidProducer(commands);
  const invalidChecksum = original.diagnostics.some(({ code }) => code === 'CHECKSUM_MISMATCH');
  if (
    !original.geometry ||
    !original.diagnostics.every(
      (d) => canReplayDiagnostic(d) || isRemovableSourceDiagnostic(d, producer),
    )
  )
    return;
  const corrected = plotOffset !== undefined || !!producer || invalidChecksum;
  if (profile === 'x2' && !corrected) return { original, output: source, corrected };
  const output = stripAttributes(
    source,
    commands,
    (name) => profile === 'x2' && name !== '.MD5' && !(producer && name === '.GenerationSoftware'),
    plotOffset,
  );
  if (output === undefined) return;
  if (corrected) {
    const verified = interpretGerber(output, {
      allowLegacySyntax: false,
      skipUnknownCommands: false,
    });
    const operands = (geometry: GeometryDocument) =>
      geometry.sourceOperations?.map(({ shape, polarity }) => [shape, polarity]);
    if (
      !verified.geometry ||
      !verified.diagnostics.every(canReplayDiagnostic) ||
      JSON.stringify(operands(verified.geometry)) !== JSON.stringify(operands(original.geometry)) ||
      JSON.stringify(verified.geometry.contours) !== JSON.stringify(original.geometry.contours)
    )
      return;
  }
  return { original, output, corrected };
}

// Manufacturing layers encode tool paths, pin markers and invisible fiducials.
// A flattened perimeter is not an equivalent drill slot or component outline.
// Rebase verified translations and individual flash moves on the source grid.
function translatedGerberSource(
  source: string,
  target: GeometryDocument,
  attributes: Readonly<Record<string, readonly string[]>>,
  profile: GerberProfile,
): string | undefined {
  const strict = interpretGerber(source, {
    allowLegacySyntax: false,
    skipUnknownCommands: false,
  });
  const plotOffset = undefinedPlotOffset(strict);
  const original =
    plotOffset === undefined ? strict : interpretGerber(source, { skipUnknownCommands: false });
  const producer = invalidProducer(original.parseResult.commands);
  const base = original.geometry;
  if (
    !base ||
    !original.diagnostics.every(
      (d) => isRedundancyWarning(d) || isRemovableSourceDiagnostic(d, producer),
    ) ||
    JSON.stringify(original.fileAttributes) !== JSON.stringify(attributes)
  )
    return;
  const datum = (geometry: GeometryDocument): PointMm | undefined => {
    const first = geometry.gerberProfilePaths?.[0]?.[0];
    return geometry.boundsMm?.min ?? (first && { x: first[0], y: first[1] });
  };
  const start = datum(base);
  const end = datum(target);
  if (!start || !end) return;
  const delta = {
    x: end.x - start.x,
    y: end.y - start.y,
  };
  const moved = transformGeometry(base, { angle: 0, translation: delta });
  // Compare at output resolution, including pad identity and reference points.
  const serial = (v: unknown) =>
    JSON.stringify(v, (_key, value) =>
      typeof value === 'number' ? Number(value.toFixed(9)) : value,
    );
  const whole =
    serial(moved.previewHairlines) === serial(target.previewHairlines) &&
    serial(moved.gerberProfilePaths) === serial(target.gerberProfilePaths) &&
    serial(moved.contours) === serial(target.contours) &&
    serial(gerberAnchors(moved)) === serial(gerberAnchors(target));
  const scale = 1e6 / (original.sourceUnits === 'in' ? 25.4 : 1);
  const onGrid = (n: number) => Math.abs(Math.round(n * scale) / scale - n) <= 1e-9;
  const dx = Math.round(delta.x * scale),
    dy = Math.round(delta.y * scale);
  if (whole && (!onGrid(delta.x) || !onGrid(delta.y))) return;
  const changes = new Map<number, string>();
  if (!whole) {
    const sourceDraws = new Map(
      base.sourceOperations?.flatMap(({ metadata, shape }) => {
        if (metadata.flash || metadata.blockFlashOrigin || metadata.aperture === null) return [];
        const draw = metadata.arcDraw ?? (shape.kind === 'capsule' ? shape : undefined);
        return draw ? [[metadata.span.startOffset, draw] as const] : [];
      }),
    );
    const originals = new Map<number, ReturnType<typeof gerberAnchors>[number][]>();
    for (const anchor of gerberAnchors(base)) {
      if (!anchor.provenance) continue;
      const offset = anchor.provenance.span.startOffset;
      const group = originals.get(offset) ?? [];
      group.push(anchor);
      originals.set(offset, group);
    }
    const position = (p: PointMm) => `X${Math.round(p.x * scale)}Y${Math.round(p.y * scale)}`;
    for (const anchor of gerberAnchors(target)) {
      if (!anchor.provenance || anchor.custom) continue;
      const offset = anchor.provenance.span.startOffset;
      const group = originals.get(offset);
      if (
        group?.some(
          ({ point }) =>
            Math.abs(anchor.point.x - point.x) <= 1e-9 &&
            Math.abs(anchor.point.y - point.y) <= 1e-9,
        )
      )
        continue;
      const prior = group?.length === 1 ? group[0] : undefined;
      if (!prior || changes.has(offset)) return;
      const dx = anchor.point.x - prior.point.x;
      const dy = anchor.point.y - prior.point.y;
      // Restore the previous modal point for following omitted axes and draws.
      if (anchor.provenance.nonFlash) {
        const draw = sourceDraws.get(offset);
        if (!draw || !onGrid(dx) || !onGrid(dy)) return;
        const movedPoint = (p: PointMm) => position({ x: p.x + dx, y: p.y + dy });
        const arc =
          'offset' in draw
            ? `I${Math.round(draw.offset.x * scale)}J${Math.round(draw.offset.y * scale)}`
            : '';
        changes.set(
          offset,
          movedPoint(draw.start) +
            'D02*' +
            movedPoint(draw.end) +
            arc +
            'D01*' +
            position(draw.end) +
            'D02*',
        );
      } else {
        if (!onGrid(anchor.point.x) || !onGrid(anchor.point.y)) return;
        changes.set(offset, position(anchor.point) + 'D03*' + position(prior.point) + 'D02*');
      }
    }
    if (!changes.size) return;
  }
  const parts: string[] = [];
  let cursor = 0;
  let blockDepth = 0;
  for (const command of original.parseResult.commands) {
    let replacement: string | undefined;
    if (command.kind === 'parameter') {
      const p = command.parameter;
      if (p.code === 'AB') {
        if (!whole) return;
        blockDepth += p.action === 'open' ? 1 : -1;
      }
      if (!whole && p.code === 'SR') return;
      if (p.code === 'TF' && ['.MD5', '.CreationDate', '.GenerationSoftware'].includes(p.name))
        replacement = '';
      if (p.code === 'FS') replacement = '%FSLAX66Y66*%';
      if (
        replacement !== undefined &&
        (command.span.startOffset !== command.blockSpan.startOffset ||
          command.span.endOffset !== command.blockSpan.endOffset)
      )
        return;
    } else if (command.kind === 'operation' && !blockDepth) {
      if (!whole)
        replacement =
          command.dCode === '03' || command.dCode === '01'
            ? changes.get(command.span.startOffset)
            : undefined;
      else
        replacement = command.raw.replace(
          /([XY])([+-]?\d+)/g,
          (_token, axis, digits) => axis + String(Number(digits) + (axis === 'X' ? dx : dy)),
        );
    }
    if (command.span.startOffset === plotOffset) replacement = `G01*${replacement ?? command.raw}`;
    if (replacement === undefined) continue;
    parts.push(source.slice(cursor, command.span.startOffset), replacement);
    cursor = command.span.endOffset;
  }
  const output = parts.join('') + source.slice(cursor);
  const verified = interpretGerber(output, {
    allowLegacySyntax: false,
    skipUnknownCommands: false,
  });
  if (!verified.geometry || !verified.diagnostics.every(isRedundancyWarning)) return;
  const exported =
    profile === 'x2' ? output : stripAttributes(output, verified.parseResult.commands);
  if (whole)
    return serial(verified.geometry.contours) === serial(target.contours) &&
      serial(verified.geometry.previewHairlines) === serial(target.previewHairlines) &&
      serial(verified.geometry.gerberProfilePaths) === serial(target.gerberProfilePaths) &&
      serial(
        gerberAnchors(verified.geometry).map(({ provenance, ...anchor }) => ({
          ...anchor,
          nonFlash: provenance?.nonFlash,
        })),
      ) ===
        serial(
          gerberAnchors(target).map(({ provenance, ...anchor }) => ({
            ...anchor,
            nonFlash: provenance?.nonFlash,
          })),
        )
      ? exported
      : undefined;
  // Union and subset edits can reorder contours. Compare complete boundaries
  // and their retained attributes without relying on transient indices or spans.
  const signature = (g: GeometryDocument) => {
    const anchors = new Map(gerberAnchors(g).map((a) => [a.contour, a]));
    const keys: string[] = [];
    for (const [i, c] of g.contours.entries()) {
      const key = gerberBoundaryKey(c);
      if (!key) return;
      const a = anchors.get(i);
      keys.push(
        serial([
          c.depth % 2,
          key,
          a?.point,
          a?.apertureAttributes,
          a?.objectAttributes,
          a?.provenance?.nonFlash,
        ]),
      );
    }
    return serial([keys.sort(), g.previewHairlines ?? []]);
  };
  const expected = signature(target);
  return expected && signature(verified.geometry) === expected ? exported : undefined;
}

// A Gerber file describes one physical image; union complete layers before emitting clear holes.
export function exportGerberLayers(
  layers: readonly {
    readonly geometry: GeometryDocument | null;
    readonly visible: boolean;
    readonly attributes?: Readonly<Record<string, readonly string[]>>;
    readonly source?: string | Uint8Array;
    readonly sourceFormat?: 'gerber' | 'svg' | 'excellon';
    readonly sourceUnits?: 'mm' | 'in' | null;
    readonly artworkEdited?: boolean | undefined;
    readonly diagnostics?: readonly GerberDiagnostic[];
  }[],
  profile: GerberProfile = 'x2',
  report?: (message: string) => void,
): string {
  const selected = layers.flatMap((layer) =>
    layer.visible && layer.geometry && hasGerberArtwork(layer) ? [layer.geometry] : [],
  );
  if (!selected.length) throw new Error('No visible resolved layers to export.');
  const hasDiagnostic = (matches: (diagnostic: GerberDiagnostic) => boolean) =>
    layers.some(
      (layer) => layer.visible && hasGerberArtwork(layer) && layer.diagnostics?.some(matches),
    );
  const warnings: string[] = [];
  if (hasDiagnostic(({ code }) => code === 'UNSUPPORTED_GEOMETRY'))
    warnings.push(
      'Gerber output contains provisional artwork. Unsupported source commands were skipped.',
    );
  if (hasDiagnostic(isMixedDrawingDiagnostic))
    warnings.push('Gerber output includes declared drawing elements from manufacturing layers.');
  const publish = (output: string) => {
    if (warnings.length) report?.(warnings.join(' '));
    return output;
  };
  const geometry =
    selected.length === 1
      ? selected[0]
      : combineArtwork(selected.map((geometry) => ({ geometry, polarity: 'dark' })));
  if (!geometry) throw new Error('No resolved artwork.');
  if (profile === 'x1') report?.('X1 output omits file, aperture and object attributes.');
  else if (selected.length > 1)
    report?.(
      'Combined Gerber output omits file attributes and may lose overlapping object associations. Export individual layers to preserve their identities.',
    );
  // Projects retain historical source after edits. Verify material before replay.
  const fileAttributes: string[] = [];
  let preferInches = false;
  if (selected.length === 1) {
    const layer = layers.find((item) => item.visible && item.geometry === geometry);
    let source = typeof layer?.source === 'string' ? layer.source : undefined;
    const gerberSource = layer?.sourceFormat === undefined || layer.sourceFormat === 'gerber';
    if (gerberSource && layer?.source instanceof Uint8Array) {
      try {
        source = new TextDecoder('utf-8', { fatal: true }).decode(layer.source);
      } catch {
        /* Historical bytes are optional. Regenerate from admitted geometry. */
      }
    }
    if (
      !layer?.artworkEdited &&
      !geometry.gerberAnchors?.length &&
      gerberSource &&
      typeof source === 'string'
    ) {
      const strict = interpretGerber(source, {
        allowLegacySyntax: false,
        skipUnknownCommands: false,
      });
      const replay = correctedReplay(source, profile, strict);
      const original = replay?.original;
      if (
        replay &&
        original?.geometry &&
        JSON.stringify(geometry.previewHairlines) ===
          JSON.stringify(original.geometry.previewHairlines) &&
        // Older projects predate stored profile centrelines; original operands still verify replay.
        (!geometry.gerberProfilePaths ||
          JSON.stringify(geometry.gerberProfilePaths) ===
            JSON.stringify(original.geometry.gerberProfilePaths)) &&
        (!layer?.attributes ||
          JSON.stringify(layer.attributes) === JSON.stringify(original.fileAttributes)) &&
        geometry.sourceOperations?.length === original.geometry.sourceOperations?.length &&
        original.geometry.sourceOperations?.every((operand, i) => {
          const saved = geometry.sourceOperations?.[i];
          if (!saved) return false;
          // Older projects have equivalent operand snapshots without slot grouping.
          const { routPath: _routPath, ...historicalMetadata } = operand.metadata;
          const expected =
            saved.metadata.routPath === undefined
              ? { ...operand, metadata: historicalMetadata }
              : operand;
          return JSON.stringify(expected) === JSON.stringify(saved);
        }) &&
        original.geometry.contours.length === geometry.contours.length &&
        original.geometry.contours.every(
          (contour, i) => JSON.stringify(contour) === JSON.stringify(geometry.contours[i]),
        )
      ) {
        if (replay.corrected)
          report?.(
            'Gerber export repaired source plot state or removed invalid generation or checksum metadata.',
          );
        return publish(replay.output);
      }
    }
    const manufacturing = layer?.attributes?.['.FileFunction']?.[0];
    preferInches = manufacturing === 'Component' && layer?.sourceUnits === 'in';
    if (
      source &&
      layer?.attributes &&
      !geometry.sourceOperations &&
      (manufacturing || /(?:%|#@! +)T[AO]/.test(source))
    ) {
      const translated = translatedGerberSource(source, geometry, layer.attributes, profile);
      if (translated) return publish(translated);
    }
    if (manufacturing && ['Component', 'Profile', 'Plated', 'NonPlated'].includes(manufacturing))
      report?.(
        `Regenerated ${manufacturing} image. Original tool paths, marker types and invisible objects may be lost. Verify before fabrication.`,
      );
    else if (profile === 'x2' && source && /(?:%|#@! +)T[AO]/.test(source))
      report?.(
        'Regenerated X2 retains identifiable contours. Split, covered or merged objects may lose attributes.',
      );
    // Layer identity survives material edits. Generation details, checksums and
    // object associations describe the original file and must not be copied.
    const retained = Object.fromEntries(
      Object.entries(layer?.attributes ?? {}).filter(
        ([name]) => !['.CreationDate', '.GenerationSoftware', '.MD5'].includes(name),
      ),
    );
    if (profile === 'x2') {
      const commands = attributeCommands('TF', retained);
      if (commands.length !== Object.keys(retained).length)
        report?.('Regenerated X2 omitted invalid or deprecated file attributes.');
      for (const command of commands) fileAttributes.push(command + '\n');
    }
  }
  // An imported region has no source flash point. Edited and newly drawn material can
  // use centroid flashes even when there is only one pad of a particular shape.
  const output =
    fileAttributes.join('') +
    exportGerber(
      geometry,
      !geometry.sourceOperations || layers.some((layer) => layer.visible && layer.artworkEdited),
      profile,
      preferInches,
    );
  // Regenerated polygons can acquire sub-micrometre non-joining edges
  // even when the original tools were valid. Read the written words before publishing.
  const verified = interpretGerber(output, {
    allowLegacySyntax: false,
    skipUnknownCommands: false,
    maxSourceLength: 8_000_000,
    maxCommands: 1_000_000,
    maxExpandedExposures: 200_000,
    maxRegionVertices: 200_001,
    maxMacroPrimitives: 40_000,
  });
  if (!verified.geometry) {
    const failure = verified.diagnostics.find(({ severity }) => severity === 'error');
    throw new Error(
      `Regenerated Gerber could not be verified. ${failure?.message ?? 'Invalid image.'}`,
    );
  }
  if (
    verified.geometry.components !== geometry.components ||
    verified.geometry.holes !== geometry.holes
  )
    throw new Error('Regenerated Gerber changes the number of material components or holes.');
  return publish(output);
}

function simplifySampledBoundary(
  vertices: readonly Vertex[],
  gridMm: number,
  toleranceMm: number,
): readonly Vertex[] {
  if (vertices.length <= 3 || toleranceMm <= 0 || vertices.some((vertex) => vertex[2]))
    return vertices;
  const count = vertices.length;
  const previous = vertices.map((_, i) => (i + count - 1) % count);
  const next = vertices.map((_, i) => (i + 1) % count);
  const removed = new Set<number>();
  let remainingWork = 4 * count;
  for (const [i, at] of vertices.entries()) {
    if (count - removed.size <= 3 || remainingWork <= 0) break;
    const before = previous[i] ?? i;
    const after = next[i] ?? i;
    const a = vertices[before];
    const b = vertices[after];
    if (
      !a ||
      !b ||
      Math.min(Math.hypot(a[0] - at[0], a[1] - at[1]), Math.hypot(b[0] - at[0], b[1] - at[1])) >=
        0.001 + 2 * gridMm
    )
      continue;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    let last = 0;
    let removable = true;
    // Check all original vertices in the replaced run. Ordered projections
    // onto the new chord bound error in both directions, including earlier removals.
    for (let j = (before + 1) % count; j !== after; j = (j + 1) % count) {
      const point = vertices[j];
      if (!point || --remainingWork < 0) {
        removable = false;
        break;
      }
      const x = point[0] - a[0];
      const y = point[1] - a[1];
      const projection = (x * dx + y * dy) / length;
      if (
        projection < last ||
        projection > length ||
        Math.abs(x * dy - y * dx) > toleranceMm * length
      ) {
        removable = false;
        break;
      }
      last = projection;
    }
    if (removable) {
      removed.add(i);
      next[before] = after;
      previous[after] = before;
    }
  }
  return removed.size ? vertices.filter((_, index) => !removed.has(index)) : vertices;
}

// Use the metric FS66 grid where it fits, and the wider physical inch grid for distant artwork.
export function exportGerber(
  geometry: GeometryDocument,
  flashSingletons = false,
  profile: GerberProfile = 'x2',
  preferInches = false,
): string {
  const profilePaths = geometry.gerberProfilePaths ?? [];
  const metricLimitMm = 999_999.999999;
  const outsideMetricGrid = (x: number, y: number) =>
    Math.abs(x) > metricLimitMm || Math.abs(y) > metricLimitMm;
  const inch =
    preferInches ||
    (geometry.boundsMm &&
      [geometry.boundsMm.min, geometry.boundsMm.max].some(({ x, y }) => outsideMetricGrid(x, y))) ||
    profilePaths.some((path) => path.some(([x, y]) => outsideMetricGrid(x, y)));
  const unitMm = inch ? 25.4 : 1;
  const gridMm = unitMm / 1e6;
  const unit = inch ? 'in' : 'mm';
  const gridName = inch ? '25.4 nm' : '1 nm';
  const keyPinDiameter = inch ? '0.014' : '0.36';
  const keyPinRadiusWord = Math.round(Number(keyPinDiameter) * 500_000);
  const coordinateWord = (integer: number, units = unit) => {
    if (!Number.isSafeInteger(integer) || Math.abs(integer) >= 1_000_000_000_000)
      throw new Error(`Gerber FS66 coordinate or offset exceeds ±999999.999999 ${units}.`);
    return String(integer === 0 ? 0 : integer);
  };
  const grid = (value: number) => Math.round((value / unitMm) * 1_000_000);
  const coordinate = (value: number) => coordinateWord(grid(value));
  const position = (x: number, y: number) => `X${coordinate(x)}Y${coordinate(y)}`;
  const dimension = (value: number) => (value / unitMm).toFixed(inch ? 10 : 6);
  const resolvedAttributes = (
    scope: 'TA' | 'TO',
    attributes: Readonly<Record<string, readonly string[]>> = {},
  ) => {
    const name = scope === 'TA' ? '.DrillTolerance' : '.CHgt';
    const fields = attributes[name];
    return attributeCommands(
      scope,
      inch && fields && !attributeIssue(scope, name, fields)
        ? { ...attributes, [name]: fields.map((field) => (Number(field) / unitMm).toFixed(12)) }
        : attributes,
    );
  };
  const lines = [
    `G04 Gerber Studio resolved artwork; ${inch ? 'inches' : 'millimetres'}; ${gridName} grid*`,
    '%FSLAX66Y66*%',
    inch ? '%MOIN*%' : '%MOMM*%',
    'G75*',
  ];
  let edges = 0,
    bytes = lines.reduce((sum, line) => sum + line.length + 1, 0);
  const append = (line: string) => {
    bytes += line.length + 1;
    if (bytes > 8_000_000) throw new Error('Gerber export exceeds 8 MB.');
    lines.push(line);
  };
  // Bound recognition before allocating keys/definitions as well as during region emission.
  if (
    geometry.contours.reduce((n, c) => n + (c.kind === 'circle' ? 2 : c.vertices.length), 0) >
    200000
  )
    throw new Error('Gerber export exceeds 200000 edges.');
  // Near-coincident arc ends can leave sub-micrometre cap edges when
  // flattened to a region. Replay a native draw only after exact image verification.
  const operands = geometry.sourceOperations;
  const drawUnits = operands?.[0]?.metadata.definition?.units;
  if (
    operands &&
    operands.length <= 200_000 &&
    operands.some(({ metadata: m }) => !m.flash) &&
    !geometry.negativeImage &&
    !geometry.gerberAnchors?.length &&
    operands.every(
      ({ shape, metadata: m }) =>
        m.definition &&
        m.definition.units === drawUnits &&
        m.definition.template === 'C' &&
        m.definition.modifiers.length === 1 &&
        (m.arcDraw || shape.kind === 'capsule' || shape.kind === 'circle'),
    )
  ) {
    const checkpoint = lines.length,
      initialBytes = bytes;
    const tools = new Map<string, number>();
    const selections = operands.map(({ metadata: m }) => {
      const diameter = (Number(m.definition?.modifiers[0]) * (m.transform?.scale ?? 1)).toFixed(9);
      const attrs = profile === 'x2' ? attributeCommands('TA', m.apertureAttributes) : [];
      const key = JSON.stringify([diameter, attrs]);
      const previous = tools.get(key);
      if (previous !== undefined) return previous;
      const tool = 10 + tools.size;
      tools.set(key, tool);
      for (const cmd of attrs) append(cmd);
      append(`%ADD${tool}C,${diameter}*%`);
      if (attrs.length) append('%TD*%');
      return tool;
    });
    // Keep inch draws on their original grid. Rounding a centre offset
    // independently to nanometres can change the reconstructed sweep.
    const drawCoordinate = (v: number) =>
      coordinateWord(Math.round((drawUnits === 'in' ? v / 25.4 : v) * 1e6), drawUnits);
    const drawPosition = (x: number, y: number) =>
      'X' + drawCoordinate(x) + 'Y' + drawCoordinate(y);
    let current: string | undefined;
    const move = (x: number, y: number) => {
      const next = drawPosition(x, y);
      if (current !== next) append(next + 'D02*');
    };
    for (const [index, { shape, metadata: m, polarity }] of operands.entries()) {
      append(polarity === 'dark' ? '%LPD*%' : '%LPC*%');
      append(`D${selections[index]}*`);
      const attrs = profile === 'x2' ? attributeCommands('TO', m.objectAttributes) : [];
      for (const cmd of attrs) append(cmd);
      // A move at the same coordinate can still separate two routed slots.
      if (m.routPath !== undefined && m.routPath !== operands[index - 1]?.metadata.routPath)
        current = undefined;
      if (m.arcDraw) {
        const { start, end, offset, clockwise } = m.arcDraw;
        move(start.x, start.y);
        current = drawPosition(end.x, end.y);
        append(clockwise ? 'G02*' : 'G03*');
        append(
          drawPosition(end.x, end.y) +
            'I' +
            drawCoordinate(offset.x) +
            'J' +
            drawCoordinate(offset.y) +
            'D01*',
        );
      } else if (m.flash) {
        current = undefined;
        append(drawPosition(m.flash.origin.x, m.flash.origin.y) + 'D03*');
      } else if (shape.kind === 'capsule' || shape.kind === 'circle') {
        const start = shape.kind === 'capsule' ? shape.start : shape.centre;
        const end = shape.kind === 'capsule' ? shape.end : shape.centre;
        append('G01*');
        move(start.x, start.y);
        current = drawPosition(end.x, end.y);
        append(drawPosition(end.x, end.y) + 'D01*');
      }
      if (attrs.length) append('%TD*%');
    }
    append('M02*');
    const nativeLines = [
      `G04 Gerber Studio native draws in ${drawUnits === 'in' ? 'inches' : 'millimetres'}*`,
      '%FSLAX66Y66*%',
      drawUnits === 'in' ? '%MOIN*%' : '%MOMM*%',
      'G75*',
      ...lines.slice(checkpoint),
    ];
    const candidate = nativeLines.join('\n') + '\n';
    const verified = interpretGerber(candidate, {
      allowLegacySyntax: false,
      skipUnknownCommands: false,
    });
    if (
      !verified.diagnostics.length &&
      verified.geometry &&
      verified.geometry.sourceOperations?.length === operands.length &&
      verified.geometry.sourceOperations.every(
        (op, i) => JSON.stringify(op.shape) === JSON.stringify(operands[i]?.shape),
      ) &&
      JSON.stringify(verified.geometry.contours) === JSON.stringify(geometry.contours)
    )
      return candidate;
    lines.length = checkpoint;
    bytes = initialBytes;
  }
  // Translation keys are evaluated on the output grid, independently of the viewer's
  // matching tolerance. Reversed traversal and cyclic start vertices describe the same boundary;
  // reflection, rotation, scale and different bulges deliberately remain different apertures.
  const normalise = (contour: Extract<Contour, { kind: 'path' }>, point: PointMm) => {
    const world = contour.vertices.map(([x, y, bulge]) => [grid(x), grid(y), bulge] as const);
    if (
      world.length < 2 ||
      world.some((a, i) => {
        const b = world[(i + 1) % world.length];
        return !b || (a[0] === b[0] && a[1] === b[1]);
      })
    )
      throw new Error(`Gerber boundary collapses on the ${gridName} output grid.`);
    const x = grid(point.x);
    const y = grid(point.y);
    // Subtract rounded world coordinates from the rounded flash point. This reconstructs
    // the very same grid vertices when the local outline is translated back at D03.
    const relative = world.map(
      ([vx, vy, bulge]) => [((vx - x) / 1e6) * unitMm, ((vy - y) / 1e6) * unitMm, bulge] as const,
    );
    const rotate = (vertices: readonly Vertex[]) => {
      let index = 0;
      for (const [i, [vx, vy]] of vertices.entries()) {
        const start = vertices[index];
        if (start && (vx < start[0] || (vx === start[0] && vy < start[1]))) index = i;
      }
      return [...vertices.slice(index), ...vertices.slice(0, index)];
    };
    const a = rotate(relative),
      b = rotate(reverseVertices(relative));
    const keyA = JSON.stringify(a),
      keyB = JSON.stringify(b);
    return {
      key: keyA < keyB ? keyA : keyB,
      vertices: keyA < keyB ? a : b,
    };
  };
  const anchors = new Map(gerberAnchors(geometry).map((anchor) => [anchor.contour, anchor]));
  const holes = geometry.contours.some((c) => c.depth % 2) ? gerberPadHoles(geometry) : undefined;
  const entries = geometry.contours
    .map((original, index) => {
      const anchor = anchors.get(index);
      const contour =
        original.kind === 'path' && (original.approximated || geometry.approximated)
          ? {
              ...original,
              vertices: simplifySampledBoundary(
                original.vertices,
                gridMm,
                0.0005 - geometry.toleranceMm - gridMm / Math.sqrt(2),
              ),
            }
          : original;
      const point = anchor?.point ?? gerberPadCentre(contour, holes?.get(index) ?? []);
      const path = contour.kind === 'path' ? normalise(contour, point) : null;
      if (contour.kind === 'circle') {
        const diameter = Math.round(contour.radius * 2e6) / 1e6;
        if (!(diameter > 0) || !Number.isFinite(diameter))
          throw new Error('Gerber circle collapses on the 1 nm output grid.');
        const dx = ((grid(contour.centre.x) - Number(coordinate(point.x))) / 1e6) * unitMm;
        const dy = ((grid(contour.centre.y) - Number(coordinate(point.y))) / 1e6) * unitMm;
        return {
          contour,
          point,
          path,
          anchor,
          circle: { diameter, dx, dy },
          obround: null,
          key: JSON.stringify(['circle', diameter, dx, dy]),
        };
      }
      // Centred horizontal/vertical capsules can use the standard obround aperture. This
      // keeps the common stencil-pad case readable by software without aperture-block support.
      const { min, max } = contourBounds(contour);
      const width = ((grid(max.x) - grid(min.x)) / 1e6) * unitMm;
      const height = ((grid(max.y) - grid(min.y)) / 1e6) * unitMm;
      let obround: { width: number; height: number } | null = null;
      if (
        contour.vertices.length === 4 &&
        width > 0 &&
        height > 0 &&
        width !== height &&
        contour.vertices.filter((v) => Math.abs(v[2]) === 1).length === 2
      ) {
        const centre = { x: min.x + (max.x - min.x) / 2, y: min.y + (max.y - min.y) / 2 };
        const travel = Math.abs(width - height) / 2;
        const dx = width > height ? travel : 0;
        const dy = height > width ? travel : 0;
        const capsule = shapeContours({
          kind: 'capsule',
          start: { x: centre.x - dx, y: centre.y - dy },
          end: { x: centre.x + dx, y: centre.y + dy },
          radius: Math.min(width, height) / 2,
        })[0];
        // Standard apertures are centred on their flash. Compare the candidate placed at
        // the rounded reference point, including the effect of half-grid dimensions.
        if (
          capsule?.kind === 'path' &&
          Math.abs((centre.x / unitMm) * 1e6 - grid(point.x)) < 1e-6 &&
          Math.abs((centre.y / unitMm) * 1e6 - grid(point.y)) < 1e-6 &&
          normalise(capsule, point).key === path?.key
        )
          obround = { width, height };
      }
      return { contour, point, path, anchor, circle: null, obround, key: path?.key };
    })
    .map((entry) => ({
      ...entry,
      enclosed: holes ? Math.abs(contourArea(entry.contour)) : 0,
      notches:
        entry.path &&
        !entry.anchor?.provenance?.nonFlash &&
        !geometry.approximated &&
        !entry.contour.approximated
          ? gerberNotchedRectangle(entry.path.vertices, grid, gridMm)
          : undefined,
      key:
        profile === 'x2' && entry.anchor?.apertureAttributes
          ? JSON.stringify([entry.key, entry.anchor.apertureAttributes])
          : entry.key,
    }))
    .sort((a, b) => b.enclosed - a.enclosed || a.contour.depth - b.contour.depth);
  const counts = new Map<string, number>();
  for (const { path } of entries) if (path) counts.set(path.key, (counts.get(path.key) ?? 0) + 1);
  const writesFlash = ({ path, contour, anchor, notches }: (typeof entries)[number]) =>
    anchor?.provenance?.nonFlash && !anchor.custom
      ? false
      : !path ||
        !!anchor ||
        !!notches ||
        (flashSingletons && contour.depth % 2 === 0) ||
        (counts.get(path.key) ?? 0) > 1;
  const fitsOutlineMacro = ({ path, obround }: (typeof entries)[number]) =>
    path &&
    !obround &&
    path.vertices.length >= 3 &&
    path.vertices.length <= 5000 &&
    path.vertices.every((v) => v[2] === 0);
  const usesRegions = entries.some(
    (entry) =>
      !writesFlash(entry) ||
      (entry.path && !entry.obround && !entry.notches && !fitsOutlineMacro(entry)),
  );
  // Pure flash images need no spare drawing aperture. Region/block output selects a small
  // circular tool only to satisfy readers that require a selected aperture inside regions.
  if (usesRegions) {
    append('%ADD10C,0.001*%');
    append('D10*');
  }
  const apertures = new Map<string, number>();
  let nextDcode = usesRegions ? 11 : 10;
  const region = (vertices: readonly Vertex[], open = true, close = true) => {
    const first = vertices[0];
    if (!first || vertices.length < 2) throw new Error('Gerber region has no closed boundary.');
    if (open) append('G36*');
    append(`${position(first[0], first[1])}D02*`);
    for (const [index, start] of vertices.entries()) {
      if (++edges > 200_000) throw new Error('Gerber export exceeds 200000 edges.');
      const end = vertices[(index + 1) % vertices.length];
      if (!end) throw new Error('Missing Gerber boundary endpoint.');
      if (position(start[0], start[1]) === position(end[0], end[1]))
        throw new Error(`Gerber boundary collapses on the ${gridName} output grid.`);
      if (start[2]) {
        const arc = bulgeArc(start, end);
        // Short arcs below half a grid step of sagitta are more stable
        // as chords. Split major arcs to avoid near-full endpoint ambiguity.
        const sagitta = 2 * arc.radius * Math.sin(arc.sweep / 4) ** 2;
        if (Math.abs(arc.sweep) < Math.PI && sagitta <= 0.0000005 * unitMm) {
          append(`G01*${position(end[0], end[1])}D01*`);
          continue;
        }
        const draw = (from: Vertex, to: Vertex) => {
          if (position(from[0], from[1]) === position(to[0], to[1]))
            throw new Error('Arc collapses on the output grid.');
          // Quantise the absolute centre once. Both halves of a split arc
          // must reconstruct the same nominal centre from their own start.
          const i = coordinateWord(grid(arc.centre.x) - grid(from[0]));
          const j = coordinateWord(grid(arc.centre.y) - grid(from[1]));
          append(`${arc.sweep > 0 ? 'G03' : 'G02'}*${position(to[0], to[1])}I${i}J${j}D01*`);
        };
        if (Math.abs(arc.sweep) > Math.PI + 1e-12) {
          if (++edges > 200000) throw new Error('Gerber export exceeds 200000 edges.');
          const angle = arc.startAngle + arc.sweep / 2;
          const mid: Vertex = [
            arc.centre.x + arc.radius * Math.cos(angle),
            arc.centre.y + arc.radius * Math.sin(angle),
            0,
          ];
          draw(start, mid);
          draw(mid, end);
        } else draw(start, end);
      } else append(`G01*${position(end[0], end[1])}D01*`);
    }
    if (close) append('G37*');
  };
  if (!geometry.contours.length && geometry.gerberProfilePaths?.length) {
    if (profile === 'x2') append('%TA.AperFunction,Profile*%');
    append('%ADD10C,0*%');
    if (profile === 'x2') append('%TD*%');
    append('D10*');
    for (const vertices of geometry.gerberProfilePaths) region(vertices, false, false);
    append('M02*');
    return `${lines.join('\n')}\n`;
  }
  // Definitions precede image objects. A block contains one dark boundary; the image polarity
  // at each flash supplies its material/hole role, preserving depth-ordered island restoration.
  for (const entry of entries) {
    const { path, key, circle, obround, notches } = entry;
    if (!writesFlash(entry) || key === undefined || apertures.has(key)) continue;
    const dcode = nextDcode++;
    apertures.set(key, dcode);
    const ta = profile === 'x2' ? resolvedAttributes('TA', entry.anchor?.apertureAttributes) : [];
    for (const command of ta) append(command);
    if (circle) {
      const { diameter, dx, dy } = circle;
      if (dx || dy) {
        append(`%AMSHAPE${dcode}*1,1,${dimension(diameter)},${dimension(dx)},${dimension(dy)},0*%`);
        append(`%ADD${dcode}SHAPE${dcode}*%`);
      } else append(`%ADD${dcode}C,${dimension(diameter)}*%`);
    } else if (obround) {
      append(`%ADD${dcode}O,${dimension(obround.width)}X${dimension(obround.height)}*%`);
    } else if (notches) {
      const decimal = (words: number) => (words / 1e6).toFixed(7);
      append(`%AMSHAPE${dcode}*`);
      // Transparent cuts keep this one flash and affect only its own footprint.
      for (const [index, { min, max }] of notches.entries())
        append(
          `21,${index ? 0 : 1},${decimal(max[0] - min[0])},${decimal(max[1] - min[1])},${decimal((min[0] + max[0]) / 2)},${decimal((min[1] + max[1]) / 2)},0*`,
        );
      append('%');
      append(`%ADD${dcode}SHAPE${dcode}*%`);
    } else if (
      entry.anchor?.apertureAttributes?.['.AperFunction']?.[0] === 'ComponentPin' &&
      path?.vertices.length === 4 &&
      path.vertices.every(([x, y, b]) => {
        const xWord = grid(x);
        const yWord = grid(y);
        return (
          !b &&
          ((Math.abs(xWord) === keyPinRadiusWord && yWord === 0) ||
            (xWord === 0 && Math.abs(yWord) === keyPinRadiusWord))
        );
      })
    ) {
      append(`%ADD${dcode}P,${keyPinDiameter}X4*%`);
    } else if (path && fitsOutlineMacro(entry)) {
      // Outline macros have wider reader support than aperture blocks. The repeated first vertex
      // closes the macro explicitly; signed winding does not create an implicit hole.
      const closed = [...path.vertices, path.vertices[0] as Vertex];
      append(
        `%AMSHAPE${dcode}*4,1,${path.vertices.length},${closed.flatMap(([x, y]) => [dimension(x), dimension(y)]).join(',')},0*%`,
      );
      append(`%ADD${dcode}SHAPE${dcode}*%`);
    } else if (path) {
      append(`%ABD${dcode}*%`);
      append('%LPD*%');
      append('D10*');
      region(path.vertices);
      append('%AB*%');
    }
    if (ta.length) append('%TD*%');
  }
  let lastPolarity: string | undefined;
  let selectedTool: number | undefined;
  const selectTool = (tool: number) => {
    if (tool !== selectedTool) append(`D${tool}*`);
    selectedTool = tool;
  };
  // Independent resolved components can have local depth zero inside another
  // component's hole. Larger enclosing boundaries must be painted first.
  // This applies to regions and flashes alike; historical source commands are never reused after edits.
  // Keep adjacent pieces of a multi-net region under one G36/G37. The
  // source net list describes the whole object, never an individual island.
  const group = (entry: (typeof entries)[number] | undefined) => {
    const anchor = entry?.anchor;
    return profile === 'x2' &&
      entry &&
      !writesFlash(entry) &&
      anchor?.provenance?.nonFlash &&
      (anchor.objectAttributes?.['.N']?.length ?? 0) > 1
      ? JSON.stringify([
          entry.contour.depth,
          anchor.provenance,
          anchor.apertureAttributes,
          anchor.objectAttributes,
        ])
      : undefined;
  };
  for (const [index, entry] of entries.entries()) {
    const { contour, point, key } = entry;
    const polarity = contour.depth % 2 ? '%LPC*%' : '%LPD*%';
    if (polarity !== lastPolarity) append(polarity);
    lastPolarity = polarity;
    const dcode = writesFlash(entry) && key !== undefined ? apertures.get(key) : undefined;
    if (dcode !== undefined) {
      selectTool(dcode);
      const to = profile === 'x2' ? resolvedAttributes('TO', entry.anchor?.objectAttributes) : [];
      for (const command of to) append(command);
      append(`${position(point.x, point.y)}D03*`);
      if (to.length) append('%TD*%');
    } else {
      selectTool(10);
      const attrs =
        profile === 'x2'
          ? [
              ...resolvedAttributes('TA', entry.anchor?.apertureAttributes),
              ...resolvedAttributes('TO', entry.anchor?.objectAttributes),
            ]
          : [];
      const id = group(entry);
      const open = !id || id !== group(entries[index - 1]);
      const close = !id || id !== group(entries[index + 1]);
      if (open) for (const command of attrs) append(command);
      if (contour.kind === 'path') region(contour.vertices, open, close);
      else {
        const {
          centre: { x, y },
          radius,
        } = contour;
        region(
          [
            [x + radius, y, 1],
            [x - radius, y, 1],
          ],
          open,
          close,
        );
      }
      if (close && attrs.length) append('%TD*%');
    }
  }
  append('M02*');
  return `${lines.join('\n')}\n`;
}
