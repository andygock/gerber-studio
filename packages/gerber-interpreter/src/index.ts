import {
  conflictingProfilePath,
  contourArea,
  type Exposure,
  freezeGeometry,
  type GeometryDocument,
  type ProgressReporter,
  resolveExposures,
  type Shape,
  type Vertex,
  validateRegionCurves,
} from '@gerber-studio/geometry';
import {
  type GerberDiagnostic,
  type GerberParseResult,
  type GerberSource,
  type MacroStatement,
  parseGerber,
  type SourceSpan,
} from '@gerber-studio/gerber-parser';
import type { PointMm } from '@gerber-studio/shared';
import { md5 } from '@noble/hashes/legacy';
import { bytesToHex, bytesToUtf8 } from '@noble/hashes/utils';
import {
  type Aperture,
  type Attributes,
  aperturePointTransform,
  flashAperture,
  identity,
  macroAperture,
  type ObjectMetadata,
  reconstructible,
  standardAperture,
  type Transform,
  transformShape,
} from './apertures.js';
import {
  DEFAULT_MAX_ARC_DEVIATION_MM,
  directedSweep,
  type ResolvedArc,
  reconstructArc,
} from './arcs.js';
import { attributeIssue, objectIssues } from './attributes.js';

export { attributeIssue, isMixedDrawingDiagnostic, validateFabricationSet } from './attributes.js';

import {
  addExact,
  type ExactCoordinate,
  type ExactPoint,
  equalArcRadii,
  exactCoordinate,
  exactDecimal,
  exactFromNumber,
  exactNumber,
  exactZero,
  multiplyExact,
  sameExactPoint,
  subtractExact,
} from './coordinates.js';
import { copperPourDiagnostics } from './copper-pours.js';
import { apertureSweep, coordinateRegion, mapCoordinate } from './legacy.js';
import {
  defaultInterpretationLimits,
  type InterpretationOptions,
  validateInterpretationOptions,
} from './options.js';
import { type CopperPlacement, redundantCopperObjects } from './redundant-objects.js';
import { validateRegionLines } from './regions.js';

export { DEFAULT_MAX_ARC_DEVIATION_MM } from './arcs.js';

const absBigInt = (value: bigint) => (value < 0n ? -value : value);

function mapBlockPath(
  path: NonNullable<ObjectMetadata['blockPath']>,
  map: (point: PointMm) => PointMm,
): NonNullable<ObjectMetadata['blockPath']> {
  return Object.freeze(
    path.map((step) =>
      step.origin ? Object.freeze({ ...step, origin: Object.freeze(map(step.origin)) }) : step,
    ),
  );
}

export {
  type CoordinateFormat,
  defaultInterpretationLimits,
  type InterpretationOptions,
  validateInterpretationOptions,
} from './options.js';

// Geometry is nullable on failure; diagnostics and parsed source remain available for inspection.
export interface Interpretation {
  readonly parseResult: GerberParseResult;
  readonly diagnostics: readonly GerberDiagnostic[];
  readonly sourceUnits: 'mm' | 'in' | null;
  readonly geometry: GeometryDocument | null;
  readonly fileAttributes: Attributes;
  readonly objects: readonly ObjectMetadata[];
}
// Own modal Gerber semantics, then resolve ordered exposures into world-mm artwork.
// Keep this interpretation boundary separate from the standalone syntax parser.
export function interpretGerber(
  source: GerberSource,
  options: InterpretationOptions = {},
  onProgress?: ProgressReporter,
): Interpretation {
  // Validate before parsing so malformed options cannot disable admission checks.
  let configurationDiagnostic: GerberDiagnostic | null = null;
  try {
    validateInterpretationOptions(options);
  } catch (cause) {
    options = {};
    configurationDiagnostic = {
      severity: 'error',
      code: 'INVALID_CONFIGURATION',
      message: cause instanceof Error ? cause.message : 'Invalid configuration.',
    };
  }
  const maxExpandedExposures =
    options.maxExpandedExposures ?? defaultInterpretationLimits.maxExpandedExposures;
  const limits = { ...defaultInterpretationLimits, ...options, maxExpandedExposures };
  const geometryLimits = { maxVertices: limits.maxGeometryVertices };
  const skipUnknownCommands = options.skipUnknownCommands !== false;
  const sourceLength = source.length;
  onProgress?.({ stage: 'Parsing source', completed: 0, total: sourceLength });
  // gerber.config.ts reaches both direct import and Worker through InterpretationOptions.
  const parseResult = parseGerber(source, {
    strict: !skipUnknownCommands,
    maxSourceLength: limits.maxSourceLength,
    maxCommands: limits.maxCommands,
    maxDiagnostics: limits.maxDiagnostics,
    allowLegacySyntax: options.allowLegacySyntax !== false,
  });
  onProgress?.({ stage: 'Parsing source', completed: sourceLength, total: sourceLength });
  const hasParseErrors = parseResult.diagnostics.some(({ severity }) => severity === 'error');
  const recoveryMessage = 'Skipped command. The recovered image may be incomplete.';
  const diagnostics = parseResult.diagnostics.map(
    (diagnostic): GerberDiagnostic =>
      !hasParseErrors &&
      diagnostic.severity === 'warning' &&
      (diagnostic.code === 'UNKNOWN_COMMAND' || diagnostic.code === 'UNSUPPORTED_G_CODE')
        ? {
            ...diagnostic,
            code: 'UNSUPPORTED_GEOMETRY',
            message: `${diagnostic.message}. ${recoveryMessage}`,
          }
        : diagnostic,
  );
  if (configurationDiagnostic) diagnostics.push(configurationDiagnostic);
  const fail = (code: string, message: string, span: SourceSpan) =>
    diagnostics.push({ severity: 'error', code, message, span });
  let units: 'mm' | 'in' | null = options.standardGerber?.units ?? null;
  let formatDeclared = false,
    unitsDeclared = false;
  let format: {
    x: readonly [number, number];
    y: readonly [number, number];
    zeroSuppression: 'leading' | 'trailing' | 'none';
    notation: 'absolute' | 'incremental';
  } | null = options.standardGerber?.format ?? null;
  const apertures = new Map<number, Aperture>();
  const definitions = new Map<number, NonNullable<ObjectMetadata['definition']>>();
  const macros = new Map<string, readonly MacroStatement[]>();
  const fileAttributes = new Map<string, readonly string[]>(),
    apertureAttributes = new Map<string, readonly string[]>(),
    objectAttributes = new Map<string, readonly string[]>();
  const attributeSnapshots = new Map<ReadonlyMap<string, readonly string[]>, Attributes>();
  const maxSnapshotEntries = 200_000;
  let snapshotEntries = 0;
  let exceededSnapshotBudget = false;
  const snapshot = (map: ReadonlyMap<string, readonly string[]>): Attributes => {
    const cached = attributeSnapshots.get(map);
    if (cached) return cached;
    // Charge copied map entries across distinct states. Field arrays are frozen when assigned.
    snapshotEntries += map.size;
    if (map !== fileAttributes && snapshotEntries > maxSnapshotEntries) {
      exceededSnapshotBudget = true;
      throw new Error(`Attribute snapshots exceed the ${maxSnapshotEntries}-entry limit.`);
    }
    const result = Object.freeze(Object.fromEntries(map));
    attributeSnapshots.set(map, result);
    return result;
  };
  const objects: ObjectMetadata[] = [];
  const sourceRecords: ObjectMetadata[] = [];
  const previewHairlines: { start: PointMm; end: PointMm }[] = [];
  type ProfilePath = { vertices: readonly Vertex[]; span: SourceSpan; offset: PointMm };
  const profiles: ProfilePath[] = [];
  let profileEdges = 0;
  const frames: {
    kind: 'AB' | 'SR';
    operations: Exposure[];
    objects: ObjectMetadata[];
    sources: ObjectMetadata[];
    blockPaths?: NonNullable<ObjectMetadata['blockPath']>[];
    profiles?: ProfilePath[];
    aperture?: number;
    repeat?: {
      xCount: number;
      yCount: number;
      xStep: number;
      yStep: number;
      exactPitch?: ExactPoint;
    };
  }[] = [];
  let transform: Transform = identity;
  let mirrorX = false,
    mirrorY = false,
    factorX = 1,
    factorY = 1,
    imageRotation = 0;
  let imageOffset = { x: 0, y: 0 },
    negativeImage = false,
    graphicStarted = false;
  const imageHeaders = new Set<string>();
  const coordinateScale = () =>
    frames.some((f) => f.kind === 'AB')
      ? { x: 1, y: 1 }
      : { x: (mirrorX ? -1 : 1) * factorX, y: (mirrorY ? -1 : 1) * factorY };
  const exactPlotPoint = (point: ExactPoint, scale: PointMm): ExactPoint => ({
    x: scale.x === 1 ? point.x : multiplyExact(point.x, exactFromNumber(scale.x)),
    y: scale.y === 1 ? point.y : multiplyExact(point.y, exactFromNumber(scale.y)),
  });
  if (options.standardGerber && !diagnostics.some((d) => d.severity === 'error')) {
    try {
      const standard = options.standardGerber;
      for (const [id, definition] of Object.entries(standard.apertures)) {
        const number = Number(id);
        if (apertures.has(number))
          throw new Error('External aperture identifiers alias the same number.');
        apertures.set(
          number,
          standardAperture(
            definition.template,
            definition.modifiers,
            standard.units === 'in' ? 25.4 : 1,
            {},
            limits.maxCoordinateMm,
          ),
        );
        definitions.set(
          number,
          Object.freeze({
            template: definition.template,
            modifiers: Object.freeze(definition.modifiers.map(String)),
            units: standard.units,
            raw: 'External aperture wheel',
          }),
        );
      }
      diagnostics.push({
        severity: 'warning',
        code: 'STANDARD_GERBER_CONTEXT',
        message: 'Using explicitly configured units, format and external aperture wheel.',
      });
    } catch (cause) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_CONFIGURATION',
        message: cause instanceof Error ? cause.message : 'Invalid external aperture wheel.',
      });
    }
  }
  // Preserve command provenance for every expanded exposure; blocks and repeats pass explicit per-operation
  // source snapshots.
  const append = (
    operations: readonly Exposure[],
    records: readonly ObjectMetadata[],
    sources?: readonly ObjectMetadata[],
  ) => {
    const frame = frames.at(-1),
      target = frame?.operations ?? exposures;
    const requiredExposures = target.length + operations.length;
    if (requiredExposures > maxExpandedExposures)
      throw new Error(
        `This command would bring the expanded exposure count to ${requiredExposures} (limit ${maxExpandedExposures}).`,
      );
    if (!frames.some((f) => f.kind === 'AB') && records.length) {
      if (negativeImage && !graphicStarted && records[0]?.polarity !== 'dark')
        throw new Error('IPNEG requires the first graphical object to be dark.');
      graphicStarted = true;
    }
    const mapping = sources ?? operations.map(() => records[0]);
    if (mapping.length !== operations.length || mapping.some((record) => !record))
      throw new Error('Missing source operation provenance.');
    snapshotEntries += mapping.reduce(
      (count, record) => count + (record?.blockPath?.length ?? 0) + Number(!!frame?.blockPaths),
      0,
    );
    if (snapshotEntries > maxSnapshotEntries) {
      exceededSnapshotBudget = true;
      throw new RangeError(
        `Placed block provenance exceeds the ${maxSnapshotEntries} entry limit.`,
      );
    }
    target.push(...operations);
    const destination = frame?.objects ?? objects;
    const recordIndex = destination.length;
    destination.push(...records);
    if (frame?.blockPaths && records[0]) {
      const record = records[0];
      const origin = record.flash?.origin ?? record.blockFlashOrigin;
      const step = Object.freeze({ index: recordIndex, ...(origin ? { origin } : {}) });
      for (const entry of mapping)
        frame.blockPaths.push(Object.freeze([step, ...(entry?.blockPath ?? [])]));
    }
    (frame?.sources ?? sourceRecords).push(...(mapping as ObjectMetadata[]));
  };
  let selected = 0;
  let operation = 0;
  let point: PointMm | null = null;
  let exactPoint: ExactPoint | null = null;
  const exposures: Exposure[] = [];
  const hasCopperDeclaration = parseResult.commands.some(
    (command) =>
      command.kind === 'parameter' &&
      command.parameter.code === 'TF' &&
      command.parameter.name === '.FileFunction' &&
      command.parameter.fields[0] === 'Copper',
  );
  const copperPlacements = new WeakMap<Shape, CopperPlacement>();
  let polarity: 'dark' | 'clear' = 'dark';
  let interpolation = options.allowLegacySyntax === false ? 0 : 1;
  let quadrant: 74 | 75 | null = null;
  let region: Vertex[][] | null = null;
  let contour: Vertex[] = [];
  let contourStart: ExactPoint | null = null;
  let contourPoints: ExactPoint[] = [];
  let contourLinear: boolean[] = [];
  type ContourSegment = {
    readonly vertexIndex: number;
    readonly before: Vertex;
    readonly circle: ExactPoint | null;
    readonly interpolation: number;
    readonly deviationMm: number;
  };
  let contourSegments: ContourSegment[] = [];
  const reverseSegments = (a: ContourSegment, b: ContourSegment) =>
    (a.interpolation === 1 && b.interpolation === 1) ||
    (a.circle !== null &&
      b.circle !== null &&
      a.interpolation !== b.interpolation &&
      sameExactPoint(a.circle, b.circle));
  let regionNoOps = 0;
  let regionNoOpSpan: SourceSpan | null = null;
  let regionRetraces = 0;
  let regionRetraceSpan: SourceSpan | null = null;
  const diagnoseArcClearance = (uncertain: boolean, span: SourceSpan) => {
    if (uncertain && diagnostics.length < limits.maxDiagnostics)
      diagnostics.push({
        severity: 'warning',
        code: 'ARC_CLEARANCE_UNCERTAIN',
        message:
          'The source arc radial band may reduce clearance between non-joining edges below 1 µm.',
        span,
      });
  };
  const finishContour = (span: SourceSpan) => {
    if (!region || !contour.length) return;
    // D02 starts a pending contour; without any D01 segments it contributes no boundary.
    if (contour.length === 1) {
      contour = [];
      return;
    }
    const first = contour[0],
      last = contour.at(-1);
    if (
      !first ||
      !last ||
      !contourStart ||
      !exactPoint ||
      !sameExactPoint(contourStart, exactPoint)
    ) {
      fail('INVALID_REGION', 'Region contour must be explicitly closed before D02 or G37.', span);
      contour = [];
      return;
    }
    // Section 4.10.3 permits a full arc alone or between both traversals
    // of a cut-in. Check the cyclic neighbours after the contour closes.
    const n = contourSegments.length;
    if (options.allowLegacySyntax === false && n > 1) {
      for (const [i, segment] of contourSegments.entries()) {
        const start = contourPoints[i],
          end = contourPoints[i + 1];
        if (segment.interpolation === 1 || !start || !end || !sameExactPoint(start, end)) continue;
        const prev = (i + n - 1) % n,
          next = (i + 1) % n;
        const a = contourPoints[prev],
          b = contourPoints[next + 1];
        if (!a || !b || !contourLinear[prev] || !contourLinear[next] || !sameExactPoint(a, b))
          fail('INVALID_REGION', 'Full arc must stand alone or terminate a cut-in.', span);
      }
    }
    // A paired reverse edge at the source seam is as inert as an interior spike.
    // Check explicit source closure first and retain the original current point.
    if (options.allowLegacySyntax !== false) {
      let peeled = 0;
      while (contourPoints.length - 2 * peeled > 3) {
        const firstSegment = contourSegments[peeled],
          lastSegment = contourSegments.at(-1 - peeled);
        if (!firstSegment || !lastSegment || !reverseSegments(firstSegment, lastSegment)) break;
        const second = contourPoints[1 + peeled],
          penultimate = contourPoints.at(-2 - peeled);
        if (!second || !penultimate || !sameExactPoint(second, penultimate)) break;
        peeled++;
      }
      if (peeled) {
        const firstRemaining = contourSegments[peeled],
          firstRemoved = contourSegments.at(-peeled);
        if (!firstRemaining || !firstRemoved) {
          fail('INVALID_REGION', 'Missing region contour segment.', span);
          contour = [];
          return;
        }
        contourPoints = contourPoints.slice(peeled, -peeled);
        contourLinear = contourLinear.slice(peeled, -peeled);
        contour = contour.slice(firstRemaining.vertexIndex, firstRemoved.vertexIndex + 1);
        contourSegments = contourSegments.slice(peeled, -peeled).map((segment) => ({
          ...segment,
          vertexIndex: segment.vertexIndex - firstRemaining.vertexIndex,
        }));
        regionRetraces += peeled;
        regionRetraceSpan ??= span;
      }
    }
    try {
      validateRegionLines(contourPoints, contourLinear);
      const deviations = contourSegments.some(({ deviationMm }) => deviationMm)
        ? contourSegments.flatMap(({ vertexIndex, deviationMm }, i) =>
            Array((contourSegments[i + 1]?.vertexIndex ?? contour.length - 1) - vertexIndex).fill(
              deviationMm,
            ),
          )
        : undefined;
      diagnoseArcClearance(
        validateRegionCurves(contour, options.allowLegacySyntax === false, deviations),
        span,
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Invalid region contour.';
      fail(message.includes('exceeds') ? 'RESOURCE_LIMIT' : 'INVALID_REGION', message, span);
      contour = [];
      return;
    }
    contour.pop();
    region.push(contour);
    contour = [];
  };
  // A stroke's resolved perimeter cannot establish centreline closure, especially
  // for zero-width profiles. Track original coordinates before sweeping the tool.
  let chain:
    | {
        key: string;
        role: string;
        span: SourceSpan;
        points: ExactPoint[];
        linear: boolean[];
        vertices: Vertex[];
        deviations: number[];
        routPath?: number;
      }
    | undefined;
  let nextRoutPath = 1;
  const recordProfile = (vertices: readonly Vertex[], span: SourceSpan) => {
    const frame = frames.at(-1);
    if (frame?.kind === 'AB') return;
    if (profileEdges + vertices.length - 1 > limits.maxGeometryVertices) {
      fail('RESOURCE_LIMIT', 'Profile paths exceed the geometry vertex limit.', span);
      return;
    }
    profileEdges += vertices.length - 1;
    (frame?.profiles ?? profiles).push({ vertices, span, offset: { x: 0, y: 0 } });
  };
  const finishChain = () => {
    if (!chain) return;
    const { role, span, points, linear, vertices, deviations } = chain;
    chain = undefined;
    const first = points[0],
      last = points.at(-1);
    if (!first || !last) return;
    const closed = sameExactPoint(first, last);
    let message: string | undefined;
    if (role === 'Rout' ? closed : !closed)
      message =
        role === 'Rout' ? 'Routed slots require open paths.' : role + ' requires a closed path.';
    else if (closed) {
      try {
        validateRegionLines(points, linear);
        diagnoseArcClearance(
          validateRegionCurves(vertices, options.allowLegacySyntax === false, deviations),
          span,
        );
        if (role === 'Profile') {
          const loop = vertices.slice(0, -1);
          if (loop.length < 2 || contourArea({ kind: 'path', vertices: loop, depth: 0 }) === 0)
            throw new Error('Profile boundary encloses no material.');
          recordProfile(vertices, span);
        }
      } catch (cause) {
        message = role + ' path: ' + (cause instanceof Error ? cause.message : 'Invalid contour.');
      }
    }
    if (message && diagnostics.length < limits.maxDiagnostics)
      diagnostics.push({ severity: 'warning', code: 'MANUFACTURING_PATH', message, span });
  };
  const closeRepeat = () => {
    const frame = frames.at(-1);
    if (frame?.kind !== 'SR' || !frame.repeat) throw new Error('SR closing without opening.');
    frames.pop();
    const repeat = frame.repeat;
    const profileCopies = frame.profiles ?? [];
    if (
      (frame.operations.length || profileCopies.length) &&
      (!Number.isFinite((repeat.xCount - 1) * repeat.xStep) ||
        !Number.isFinite((repeat.yCount - 1) * repeat.yStep))
    )
      throw new RangeError('Active step-and-repeat distance overflows millimetres.');
    const repeatExposures = repeat.xCount * repeat.yCount * frame.operations.length;
    if (repeatExposures > maxExpandedExposures)
      throw new RangeError(
        `Step-and-repeat would produce ${repeatExposures} exposures (limit ${maxExpandedExposures}) from ${frame.operations.length} exposures repeated ${repeat.xCount} × ${repeat.yCount}.`,
      );
    if (exposures.length + repeatExposures > maxExpandedExposures)
      throw new RangeError(
        `This command would bring the expanded exposure count to ${exposures.length + repeatExposures} (limit ${maxExpandedExposures}).`,
      );
    // Coordinate-only MI/SF was applied when plotting; I/J copy distances remain physical.
    if (
      objects.length + repeat.xCount * repeat.yCount * frame.objects.length >
      maxExpandedExposures
    )
      throw new RangeError('Step-and-repeat object metadata exceeds the expansion limit.');
    const edgesPerCopy = profileCopies.reduce((sum, path) => sum + path.vertices.length - 1, 0);
    profileEdges += (repeat.xCount * repeat.yCount - 1) * edgesPerCopy;
    if (profileEdges > limits.maxGeometryVertices)
      throw new RangeError('Repeated profile paths exceed the geometry vertex limit.');
    for (let x = 0; x < repeat.xCount; x++)
      for (let y = 0; y < repeat.yCount; y++) {
        const offset = { x: x * repeat.xStep, y: y * repeat.yStep };
        const pitch = repeat.exactPitch;
        const exactOffset = pitch && {
          x: { ...pitch.x, numerator: pitch.x.numerator * BigInt(x) },
          y: { ...pitch.y, numerator: pitch.y.numerator * BigInt(y) },
        };
        const routeCopies = new Map<number, number>();
        for (const path of profileCopies) profiles.push({ ...path, offset });
        append(
          frame.operations.map((e) => {
            const shape = transformShape(e.shape, identity, offset, limits.maxGeometryVertices);
            const placement = copperPlacements.get(e.shape);
            // Keep over-budget pitches on the existing geometry path. Their shifted
            // copies lack an exact position for redundancy comparisons.
            if (placement && exactOffset)
              copperPlacements.set(shape, { ...placement, offset: exactOffset });
            else if (placement && x === 0 && y === 0) copperPlacements.set(shape, placement);
            return { ...e, shape };
          }),
          frame.objects,
          frame.sources.map((record) => {
            if (record.routPath !== undefined) {
              let copy = routeCopies.get(record.routPath);
              if (copy === undefined) {
                copy = nextRoutPath++;
                routeCopies.set(record.routPath, copy);
              }
              return Object.freeze({ ...record, routPath: copy });
            }
            return record.flash
              ? Object.freeze({
                  ...record,
                  flash: Object.freeze({
                    ...record.flash,
                    origin: Object.freeze({
                      x: record.flash.origin.x + x * repeat.xStep,
                      y: record.flash.origin.y + y * repeat.yStep,
                    }),
                  }),
                })
              : record.blockFlashOrigin
                ? Object.freeze({
                    ...record,
                    blockFlashOrigin: Object.freeze({
                      x: record.blockFlashOrigin.x + x * repeat.xStep,
                      y: record.blockFlashOrigin.y + y * repeat.yStep,
                    }),
                    ...(record.blockPath
                      ? {
                          blockPath: mapBlockPath(record.blockPath, (origin) => ({
                            x: origin.x + offset.x,
                            y: origin.y + offset.y,
                          })),
                        }
                      : {}),
                  })
                : record;
          }),
        );
      }
    point = null;
    exactPoint = null;
  };
  let commandsProcessed = 0;
  for (const [index, command] of parseResult.commands.entries()) {
    if (exceededSnapshotBudget) break;
    if (index % 64 === 0)
      onProgress?.({
        stage: 'Interpreting commands',
        completed: index,
        total: parseResult.commands.length,
      });
    const error = (code: string, message: string) => fail(code, message, command.span);
    if (exposures.length > maxExpandedExposures) {
      error(
        'RESOURCE_LIMIT',
        `Expanded exposure count is ${exposures.length} (limit ${maxExpandedExposures}).`,
      );
      break;
    }
    const regionVertices = region?.reduce((n, c) => n + c.length, contour.length) ?? 0;
    if (regionVertices > limits.maxRegionVertices) {
      error(
        'RESOURCE_LIMIT',
        `Open region contains ${regionVertices} vertices (limit ${limits.maxRegionVertices}).`,
      );
      break;
    }
    commandsProcessed = index + 1;
    if (command.kind === 'unknown') continue;
    const metadata = (aperture: number | null): ObjectMetadata => {
      const definition = aperture === null ? undefined : apertures.get(aperture);
      const apertureDefinition = aperture === null ? undefined : definitions.get(aperture);
      return Object.freeze({
        span: command.span,
        polarity,
        aperture,
        apertureAttributes:
          aperture === null
            ? snapshot(apertureAttributes)
            : (apertures.get(aperture)?.attributes ?? {}),
        objectAttributes: snapshot(objectAttributes),
        ...(definition?.blockMetadata ? { contained: definition.blockMetadata } : {}),
        ...(apertureDefinition ? { definition: apertureDefinition } : {}),
        transform: Object.freeze({ ...transform }),
      });
    };
    if (command.kind === 'parameter') {
      const p = command.parameter;
      if (p.code === 'AB' || p.code === 'SR') finishChain();
      try {
        if (p.code === 'FS') {
          if (formatDeclared)
            error('FORMAT_REDEFINED', 'Coordinate format cannot change within a file.');
          format = p;
          formatDeclared = true;
        } else if (p.code === 'MO') {
          if (unitsDeclared) error('UNITS_REDEFINED', 'Units cannot change within a file.');
          units = p.units;
          unitsDeclared = true;
        } else if (['AS', 'IN', 'IP', 'IR', 'MI', 'SF', 'OF'].includes(p.code)) {
          if (graphicStarted || frames.length || imageHeaders.has(p.code))
            throw new Error(`${p.code} must occur once before graphical objects.`);
          imageHeaders.add(p.code);
          if (p.code === 'AS') fileAttributes.set('Legacy.AS', Object.freeze([p.axes]));
          else if (p.code === 'IN') fileAttributes.set('Legacy.IN', Object.freeze([p.name]));
          else if (p.code === 'IP') negativeImage = p.polarity === 'negative';
          else if (p.code === 'IR') imageRotation = p.rotation;
          else if (p.code === 'MI') {
            mirrorX = p.a;
            mirrorY = p.b;
          } else if (p.code === 'SF') {
            factorX = p.a;
            factorY = p.b;
          } else if (p.code === 'OF') {
            if (!units && (p.a !== 0 || p.b !== 0))
              throw new Error('OF requires declared units or explicit Standard Gerber context.');
            const scale = units === 'in' ? 25.4 : 1;
            imageOffset = { x: p.a * scale, y: p.b * scale };
          }
        } else if (p.code === 'IC') {
          // Only the named inert ICAS exporter marker is accepted by the parser.
        } else if (p.code === 'LN') fileAttributes.set('Legacy.LN', Object.freeze([p.name]));
        else if (p.code === 'AM') {
          if (macros.has(p.name)) throw new Error('Macro name already defined.');
          macros.set(p.name, p.statements);
        } else if (p.code === 'AD') {
          const number = Number(p.aperture),
            values = p.modifiers.map(Number);
          if (!units || number < 10 || values.some((v) => !Number.isFinite(v)))
            throw new Error('Require aperture D10+ after units.');
          if (frames.some((f) => f.kind === 'AB' && f.aperture === number))
            throw new Error('Aperture identifier reserved by open block.');
          if (apertures.has(number)) {
            if (options.allowLegacySyntax === false)
              throw new Error('Aperture identifier already defined.');
            diagnostics.push({
              severity: 'warning',
              code: 'APERTURE_REASSIGNMENT',
              message: `Historical reassignment of D${number}; earlier objects retain their definition.`,
              span: command.span,
            });
          }
          const scale = units === 'in' ? 25.4 : 1,
            attributes = snapshot(apertureAttributes),
            macro = macros.get(p.template);
          apertures.set(
            number,
            macro
              ? macroAperture(
                  macro,
                  values,
                  scale,
                  attributes,
                  options.allowLegacySyntax !== false &&
                    options.allowMacroVariableReassignment !== false,
                  (span) =>
                    diagnostics.push({
                      severity: 'warning',
                      code: 'MACRO_VARIABLE_REASSIGNMENT',
                      message: 'Historical macro variable reassignment allowed by configuration.',
                      span,
                    }),
                  {
                    allowLegacySyntax: options.allowLegacySyntax !== false,
                    limits,
                    onCompatibility: (kind, count, span) =>
                      diagnostics.push({
                        severity: 'warning',
                        code:
                          kind === 'noop'
                            ? 'LEGACY_MACRO_OUTLINE_NOOP'
                            : 'LEGACY_MACRO_OUTLINE_RETRACE',
                        message:
                          kind === 'noop'
                            ? `Ignored ${count} redundant zero-length macro outline edge(s).`
                            : `Removed ${count} exact out-and-back macro outline retrace pair(s).`,
                        span,
                      }),
                  },
                )
              : standardAperture(p.template, values, scale, attributes, limits.maxCoordinateMm),
          );
          definitions.set(
            number,
            Object.freeze({
              template: p.template,
              modifiers: Object.freeze([...p.modifiers]),
              units,
              raw: command.raw,
              span: command.span,
            }),
          );
        } else if (p.code === 'LP') {
          if (region) throw new Error('Polarity cannot change within a region.');
          polarity = p.polarity;
        } else if (p.code === 'LM') transform = { ...transform, mirror: p.mirror };
        else if (p.code === 'LR') transform = { ...transform, rotation: p.value % 360 };
        else if (p.code === 'LS') {
          if (!(p.value > 0) || !Number.isFinite(p.value))
            throw new Error('Scale must be finite and positive.');
          transform = { ...transform, scale: p.value };
        } else if (p.code === 'AB') {
          if (p.action === 'open') {
            const number = Number(p.aperture);
            if (
              frames.length >= 16 ||
              apertures.has(number) ||
              frames.some((f) => f.kind === 'AB' && f.aperture === number)
            )
              throw new Error('Invalid duplicate or deeply nested aperture block.');
            frames.push({
              kind: 'AB',
              aperture: number,
              operations: [],
              objects: [],
              sources: [],
              blockPaths: [],
            });
            definitions.set(
              number,
              Object.freeze({
                template: 'Aperture block',
                modifiers: [],
                units: units ?? 'mm',
                raw: command.raw,
                span: command.span,
              }),
            );
          } else {
            const frame = frames.at(-1);
            if (frame?.kind !== 'AB' || frame.aperture === undefined)
              throw new Error('AB closing without matching opening.');
            frames.pop();
            apertures.set(frame.aperture, {
              block: frame.operations,
              blockMetadata: Object.freeze(frame.objects),
              blockPaths: Object.freeze(frame.blockPaths ?? []),
              attributes: snapshot(apertureAttributes),
              cache: new Map(),
            });
            point = null;
            exactPoint = null;
          }
        } else if (p.code === 'SR') {
          if (frames.at(-1)?.kind === 'SR') closeRepeat();
          const repeat = p.repeat;
          if (repeat && !p.legacyIdentity) {
            if (!units || frames.length || repeat.xCount * repeat.yCount > maxExpandedExposures)
              throw new Error('Invalid or excessive repeat block.');
            const scale = units === 'in' ? 25.4 : 1;
            const pitch = (count: number, step: string) =>
              count === 1 ? exactZero : exactDecimal(step, units === 'in');
            const exactXStep = hasCopperDeclaration
              ? pitch(repeat.xCount, repeat.xStep)
              : undefined;
            const exactYStep = hasCopperDeclaration
              ? pitch(repeat.yCount, repeat.yStep)
              : undefined;
            frames.push({
              kind: 'SR',
              operations: [],
              objects: [],
              sources: [],
              profiles: [],
              repeat: {
                xCount: repeat.xCount,
                yCount: repeat.yCount,
                // A single-copy axis never uses its step. Convert only active
                // axes so a finite unused inch value cannot overflow in mm.
                xStep: repeat.xCount === 1 ? 0 : Number(repeat.xStep) * scale,
                yStep: repeat.yCount === 1 ? 0 : Number(repeat.yStep) * scale,
                ...(exactXStep && exactYStep
                  ? { exactPitch: { x: exactXStep, y: exactYStep } }
                  : {}),
              },
            });
          } else if (frames.length) throw new Error('SR is forbidden within aperture blocks.');
        } else if (p.code === 'TF' || p.code === 'TA' || p.code === 'TO' || p.code === 'TD') {
          if (region) throw new Error('Attribute commands cannot occur inside a region.');
          if (p.code === 'TD') {
            if (p.fields.length) throw new Error('TD accepts a name or an empty body.');
            if (p.name) {
              if (apertureAttributes.delete(p.name)) attributeSnapshots.delete(apertureAttributes);
              if (objectAttributes.delete(p.name)) attributeSnapshots.delete(objectAttributes);
            } else {
              apertureAttributes.clear();
              objectAttributes.clear();
              attributeSnapshots.delete(apertureAttributes);
              attributeSnapshots.delete(objectAttributes);
            }
          } else {
            const map =
              p.code === 'TF'
                ? fileAttributes
                : p.code === 'TA'
                  ? apertureAttributes
                  : objectAttributes;
            if (
              [fileAttributes, apertureAttributes, objectAttributes].some(
                (domain) => domain !== map && domain.has(p.name),
              )
            )
              throw new Error('Attribute names must be unique across TF, TA and TO domains.');
            if (p.code === 'TF' && map.has(p.name))
              throw new Error('File attributes are immutable.');
            if (p.code === 'TF' && p.name === '.MD5') {
              const commands = parseResult.commands;
              if (commands[commands.length - 2] !== command || commands.at(-1)?.raw !== 'M02*')
                throw new Error('.MD5 must immediately precede M02.');
              const text = typeof source === 'string' ? source : bytesToUtf8(source);
              const prefix = text.slice(0, command.span.startOffset).replace(/[\r\n]/g, '');
              if (p.fields.length !== 1 || p.fields[0]?.toLowerCase() !== bytesToHex(md5(prefix)))
                diagnostics.push({
                  severity: 'warning',
                  code: 'CHECKSUM_MISMATCH',
                  message: 'Gerber .MD5 checksum mismatch. File integrity is unverified.',
                  span: command.span,
                });
            }
            const issue =
              attributeIssue(p.code, p.name, p.fields) ??
              (graphicStarted && p.code === 'TF' && p.name.startsWith('.') && p.name !== '.MD5'
                ? p.name + ' belongs in the file header.'
                : undefined);
            if (issue && diagnostics.length < limits.maxDiagnostics)
              diagnostics.push({
                severity: 'warning',
                code: 'ATTRIBUTE_SEMANTICS',
                message: issue,
                span: command.span,
              });
            if (map.size >= 1000 && !map.has(p.name))
              throw new Error(
                `${p.code} already has ${map.size} attributes (limit 1000). Adding "${p.name}" would exceed that limit.`,
              );
            if (
              p.name === '.AperFunction' &&
              ['Drawing', 'CutOut', 'Slot', 'Cavity'].includes(p.fields[0] ?? '')
            )
              diagnostics.push({
                severity: 'warning',
                code: 'LEGACY_ATTRIBUTE',
                message: 'Deprecated .AperFunction value preserved.',
                span: command.span,
              });
            map.set(p.name, Object.freeze([...p.fields]));
            attributeSnapshots.delete(map);
          }
        }
      } catch (cause) {
        error(
          exceededSnapshotBudget || cause instanceof RangeError
            ? 'RESOURCE_LIMIT'
            : p.code === 'AD'
              ? 'UNSUPPORTED_APERTURE'
              : 'INVALID_ADVANCED_STATE',
          cause instanceof Error ? cause.message : 'Invalid advanced state.',
        );
      }
      continue;
    }
    if (command.kind === 'end') {
      finishChain();
      if (frames.at(-1)?.kind === 'SR') {
        try {
          closeRepeat();
        } catch (cause) {
          error(
            'RESOURCE_LIMIT',
            cause instanceof Error ? cause.message : 'Repeat closure failed.',
          );
        }
      }
      continue;
    }
    if (command.kind !== 'operation') continue;
    for (const raw of command.gCodes) {
      const g = Number(raw);
      if ([1, 2, 3].includes(g)) interpolation = g;
      else if (g === 54 || g === 55) continue;
      else if (g === 70 || g === 71) units = g === 70 ? 'in' : 'mm';
      else if (g === 90 || g === 91) {
        if (format) format = { ...format, notation: g === 90 ? 'absolute' : 'incremental' };
        // Historical headers may set notation before FS; the later FS declaration wins.
      } else if (g === 74 || g === 75) quadrant = g;
      else if (g === 36) {
        finishChain();
        if (region) error('INVALID_REGION', 'Nested regions are invalid.');
        region = [];
        contour = [];
        contourStart = null;
        regionNoOps = 0;
        regionNoOpSpan = null;
        regionRetraces = 0;
        regionRetraceSpan = null;
      } else if (g === 37) {
        if (!region) error('INVALID_REGION', 'G37 requires G36.');
        else {
          finishContour(command.span);
          if (regionNoOps && regionNoOpSpan)
            diagnostics.push({
              severity: 'warning',
              code: 'LEGACY_REGION_NOOP',
              message: `Ignored ${regionNoOps} redundant zero-length linear draw(s) in this region.`,
              span: regionNoOpSpan,
            });
          if (regionRetraces && regionRetraceSpan)
            diagnostics.push({
              severity: 'warning',
              code: 'LEGACY_REGION_RETRACE',
              message: `Removed ${regionRetraces} exact out-and-back retrace pair(s) from this region.`,
              span: regionRetraceSpan,
            });
          if (!region.length || region.some((c) => c.length < 2))
            error('INVALID_REGION', 'Region requires closed non-degenerate contours.');
          else {
            try {
              if (
                fileAttributes.get('.FileFunction')?.[0] === 'Profile' ||
                apertureAttributes.get('.AperFunction')?.[0] === 'Profile'
              )
                for (const vertices of region) {
                  const first = vertices[0];
                  if (first) recordProfile([...vertices, first], command.span);
                }
              append(
                // Gerber fills each contour independently, then unions its material.
                region.map((vertices) => ({
                  shape: coordinateRegion([vertices], coordinateScale(), limits),
                  polarity,
                })),
                [metadata(null)],
              );
            } catch (cause) {
              error(
                'RESOURCE_LIMIT',
                cause instanceof Error ? cause.message : 'Exposure limit exceeded.',
              );
            }
          }
          region = null;
        }
      } else error('UNSUPPORTED_INTERPOLATION', `G${raw} is not supported.`);
    }
    const d = command.dCode === undefined ? operation : Number(command.dCode);
    if (d >= 10) {
      if (!apertures.has(d)) error('UNDEFINED_APERTURE', `Aperture D${d} is not defined.`);
      if (Object.keys(command.coordinates).length)
        error('INVALID_SELECTION', 'Aperture selection cannot contain coordinates.');
      selected = d;
      operation = 0;
      continue;
    }
    if (!Object.keys(command.coordinates).length && command.dCode === undefined) continue;
    if (d < 1 || d > 3) {
      error('INVALID_OPERATION', 'Require D01, D02 or D03.');
      continue;
    }
    operation = d === 1 ? 1 : 0;
    if (!format || !units) {
      error(
        'MISSING_STATE',
        'Require FS/units or explicit standardGerber format, units and external aperture wheel.',
      );
      continue;
    }
    const activeFormat = format;
    const decode = (
      raw: string | undefined,
      axis: 'x' | 'y',
      offset = false,
    ): ExactCoordinate | null => {
      if (raw === undefined)
        return offset
          ? exactZero
          : (exactPoint?.[axis] ?? (activeFormat.notation === 'incremental' ? exactZero : null));
      const [integer, decimal] = activeFormat[axis];
      const sign = raw.startsWith('-') ? -1 : 1;
      const digits = raw.replace(/^[+-]/, '');
      if (!raw.includes('.') && digits.length > integer + decimal) {
        error(
          'COORDINATE_OVERFLOW',
          `${offset ? (axis === 'x' ? 'I' : 'J') : axis.toUpperCase()} coordinate ${raw} has ${digits.length} digits (FS width ${integer + decimal}).`,
        );
        return null;
      }
      if (raw.includes('.')) {
        const [whole = '', fraction = ''] = digits.split('.');
        let value: ExactCoordinate;
        try {
          value = exactCoordinate(
            `${sign < 0 ? '-' : ''}${whole}${fraction}`,
            fraction.length,
            units === 'in',
          );
        } catch (cause) {
          error(
            'RESOURCE_LIMIT',
            cause instanceof Error ? cause.message : 'Coordinate precision exceeded.',
          );
          return null;
        }
        const result =
          !offset && activeFormat.notation === 'incremental'
            ? addExact(exactPoint?.[axis] ?? exactZero, value)
            : value;
        const coordinateMm = exactNumber(result);
        if (!Number.isFinite(coordinateMm) || Math.abs(coordinateMm) > limits.maxCoordinateMm) {
          error(
            'COORDINATE_OVERFLOW',
            `Gerber coordinate word ${raw} resolves to ${coordinateMm} mm (absolute limit ${limits.maxCoordinateMm} mm).`,
          );
          return null;
        }
        return result;
      }
      if (activeFormat.zeroSuppression === 'none' && digits.length !== integer + decimal) {
        error(
          'AMBIGUOUS_COORDINATE',
          'No-suppression integer coordinate must have the full FS width.',
        );
        return null;
      }
      const padded =
        activeFormat.zeroSuppression === 'leading'
          ? digits.padStart(integer + decimal, '0')
          : digits.padEnd(integer + decimal, '0');
      const value = exactCoordinate(`${sign < 0 ? '-' : ''}${padded}`, decimal, units === 'in');
      const result =
        !offset && activeFormat.notation === 'incremental'
          ? addExact(exactPoint?.[axis] ?? exactZero, value)
          : value;
      const coordinateMm = exactNumber(result);
      if (!Number.isFinite(coordinateMm) || Math.abs(coordinateMm) > limits.maxCoordinateMm) {
        error(
          'COORDINATE_OVERFLOW',
          `Gerber coordinate word ${raw} resolves to ${coordinateMm} mm (absolute limit ${limits.maxCoordinateMm} mm).`,
        );
        return null;
      }
      return result;
    };
    const exactX = decode(command.coordinates.x, 'x');
    const exactY = decode(command.coordinates.y, 'y');
    if (exactX === null || exactY === null) {
      error('MISSING_COORDINATE', 'Initial position requires X and Y.');
      continue;
    }
    const x = exactNumber(exactX),
      y = exactNumber(exactY);
    const exactNext = { x: exactX, y: exactY };
    const next = { x, y };
    let arcs: readonly ResolvedArc[] | null = null;
    let arcCircle: ExactPoint | null = null;
    let sourceArcCentre: ExactPoint | undefined;
    let arcDeviationMm = 0;
    if (d === 1 && !interpolation) {
      error('UNDEFINED_PLOT_STATE', 'Set G01, G02 or G03 before D01.');
      continue;
    }
    let arcDraw: ObjectMetadata['arcDraw'];
    if (d === 1 && interpolation !== 1 && point) {
      if (
        options.allowLegacySyntax === false &&
        (command.coordinates.i === undefined || command.coordinates.j === undefined)
      ) {
        error('INVALID_ARC', 'Circular interpolation requires explicit I and J.');
        continue;
      }
      const exactI = decode(command.coordinates.i, 'x', true),
        exactJ = decode(command.coordinates.j, 'y', true);
      const i = exactI === null ? 0 : exactNumber(exactI),
        j = exactJ === null ? 0 : exactNumber(exactJ);
      if (!quadrant || exactI === null || exactJ === null || !exactPoint || (i === 0 && j === 0))
        error(
          'INVALID_ARC',
          'Circular interpolation requires G74/G75 and a non-zero centre offset.',
        );
      else {
        const start = point;
        if (quadrant === 75 && !frames.length && !region)
          arcDraw = Object.freeze({
            start: Object.freeze({ ...point }),
            end: Object.freeze({ ...next }),
            offset: Object.freeze({ x: i, y: j }),
            clockwise: interpolation === 2,
          });
        const exactStart = exactPoint;
        const coincident = sameExactPoint(exactPoint, exactNext);
        const displacement = {
          x: subtractExact(exactNext.x, exactPoint.x),
          y: subtractExact(exactNext.y, exactPoint.y),
        };
        const dx = exactNumber(displacement.x),
          dy = exactNumber(displacement.y);
        const candidates =
          quadrant === 75
            ? [[i, j]]
            : [
                [Math.abs(i), Math.abs(j)],
                [-Math.abs(i), Math.abs(j)],
                [Math.abs(i), -Math.abs(j)],
                [-Math.abs(i), -Math.abs(j)],
              ];
        let bestResidual = Infinity;
        let nearestResidual = Infinity;
        let nearestSweep = 0;
        let reconstructionFailure = '';
        let recoveredSweep = 0;
        const maxDeviation =
          options.maxArcDeviationMm ?? (quadrant === 74 ? DEFAULT_MAX_ARC_DEVIATION_MM : Infinity);
        const deviationLimit = Number.isFinite(maxDeviation) ? ` (limit ${maxDeviation} mm)` : '';
        // Prefer a specification-eligible centre before considering rounded legacy quarters.
        for (const recoverQuarter of [false, true]) {
          if (
            arcs ||
            (recoverQuarter &&
              (quadrant !== 74 || options.allowLegacySyntax === false || maxDeviation === 0))
          )
            break;
          for (const [ox = 0, oy = 0] of candidates) {
            const centre = { x: start.x + ox, y: start.y + oy };
            const radius = Math.hypot(ox, oy);
            const sourceOffset = {
              x: {
                ...exactI,
                numerator: ox < 0 ? -absBigInt(exactI.numerator) : absBigInt(exactI.numerator),
              },
              y: {
                ...exactJ,
                numerator: oy < 0 ? -absBigInt(exactJ.numerator) : absBigInt(exactJ.numerator),
              },
            };
            const exactRadii = equalArcRadii(displacement, sourceOffset);
            const residual = exactRadii ? 0 : Math.abs(Math.hypot(dx - ox, dy - oy) - radius);
            const startAngle = Math.atan2(-oy, -ox);
            const direction = interpolation === 3 ? 1 : -1;
            // Use displacement in the cross product so a small angular change
            // survives even when two absolute polar angles round to the same value.
            const heading = Math.atan2(oy * dx - ox * dy, ox * (ox - dx) + oy * (oy - dy));
            const sweep =
              quadrant === 75 && coincident ? 2 * Math.PI : directedSweep(0, heading, direction);
            if (residual < nearestResidual) {
              nearestResidual = residual;
              nearestSweep = sweep;
            }
            if (
              (maxDeviation === 0 && !exactRadii) ||
              residual > maxDeviation + Number.EPSILON * radius * 8
            )
              continue;
            const excess = sweep - Math.PI / 2;
            if (quadrant === 74) {
              if (!recoverQuarter && excess > 1e-9) continue;
              if (
                recoverQuarter &&
                (excess <= 1e-9 ||
                  excess > Math.min(Math.atan2(maxDeviation, radius), Math.PI / 180))
              )
                continue;
            }
            if (residual >= bestResidual) continue;
            try {
              // A full circle's radius comes directly from I/J. Subtracting the rounded
              // absolute centre can invent a microscopic hole when stroke and track radii match.
              arcs =
                quadrant === 75 && coincident
                  ? [
                      {
                        start,
                        end: next,
                        centre,
                        radius,
                        startAngle: Math.atan2(-oy, -ox),
                        sweep: direction * sweep,
                      },
                    ]
                  : exactRadii
                    ? [{ start, end: next, centre, radius, startAngle, sweep: direction * sweep }]
                    : reconstructArc(
                        { x: 0, y: 0 },
                        { x: dx, y: dy },
                        { x: ox, y: oy },
                        direction * sweep,
                      ).map((arc, index, pieces) => ({
                        ...arc,
                        start:
                          index === 0
                            ? start
                            : { x: start.x + arc.start.x, y: start.y + arc.start.y },
                        end:
                          index === pieces.length - 1
                            ? next
                            : { x: start.x + arc.end.x, y: start.y + arc.end.y },
                        centre: { x: start.x + arc.centre.x, y: start.y + arc.centre.y },
                      }));
              sourceArcCentre =
                sweep === 0
                  ? undefined
                  : {
                      x: addExact(exactStart.x, sourceOffset.x),
                      y: addExact(exactStart.y, sourceOffset.y),
                    };
              arcCircle = exactRadii ? (sourceArcCentre ?? null) : null;
              bestResidual = residual;
              arcDeviationMm = residual;
              recoveredSweep = recoverQuarter ? sweep : 0;
            } catch (cause) {
              reconstructionFailure =
                cause instanceof Error ? cause.message : 'Arc reconstruction failed.';
            }
          }
        }
        if (arcs && recoveredSweep)
          diagnostics.push({
            severity: 'warning',
            code: 'ARC_QUADRANT_ROUNDING',
            message: `Legacy G74 quarter-arc recovery: directed sweep ${(recoveredSweep * 180) / Math.PI}° slightly exceeds 90°; bounded by the ${maxDeviation} mm source-deviation budget and 1° maximum excess. Exact endpoint preserved.`,
            span: command.span,
          });
        if (arcs && bestResidual > 1e-9)
          diagnostics.push({
            severity: 'warning',
            code: 'ARC_ROUNDING',
            message: `Arc endpoint radius differs by ${bestResidual} mm${deviationLimit}; reconstructed ${arcs.length} endpoint-preserving arc segment(s) inside the source radial band.`,
            span: command.span,
          });
        if (!arcs)
          error(
            'INVALID_ARC',
            `Arc rejected: nearest radius deviation ${nearestResidual} mm${deviationLimit}, directed sweep ${(nearestSweep * 180) / Math.PI}° in G${quadrant}. ${reconstructionFailure || (nearestResidual > maxDeviation + 1e-10 ? 'Source deviation exceeds the configured budget.' : 'No centre candidate satisfies the quadrant limit.')}`,
          );
      }
    } else if (
      d === 1 &&
      interpolation === 1 &&
      (command.coordinates.i !== undefined || command.coordinates.j !== undefined)
    )
      error('INVALID_ARC', 'G01 cannot contain centre offsets.');
    const aperture = apertures.get(selected);
    let routPath: number | undefined;
    if (!region && !frames.some((f) => f.kind === 'AB')) {
      const file = fileAttributes.get('.FileFunction')?.[0];
      const fn = aperture?.attributes['.AperFunction'];
      const role =
        file === 'Profile' || fn?.[0] === 'Profile'
          ? 'Profile'
          : file === 'Plated' || file === 'NonPlated'
            ? 'Rout'
            : fn?.[0] === 'ComponentOutline'
              ? 'ComponentOutline'
              : undefined;
      if (d !== 1 || !role || !point || !exactPoint) finishChain();
      else {
        const key = JSON.stringify([role, fn, objectAttributes.get('.C'), polarity]);
        if (chain?.key !== key) finishChain();
        chain ??= {
          key,
          role,
          span: command.span,
          points: [exactPoint],
          linear: [],
          vertices: [],
          deviations: [],
          ...(role === 'Rout' ? { routPath: nextRoutPath++ } : {}),
        };
        routPath = chain.routPath;
        chain.points.push(exactNext);
        chain.linear.push(!arcs);
        let start = point;
        for (const arc of arcs ?? []) {
          const full = Math.abs(arc.sweep) > Math.PI * 1.999999;
          const bulge = Math.tan(arc.sweep / (full ? 8 : 4));
          chain.vertices.push([start.x, start.y, bulge]);
          chain.deviations.push(arcDeviationMm);
          if (full) {
            chain.vertices.push([2 * arc.centre.x - start.x, 2 * arc.centre.y - start.y, bulge]);
            chain.deviations.push(arcDeviationMm);
          }
          start = arc.end;
        }
        if (!arcs) {
          chain.vertices.push([point.x, point.y, 0]);
          chain.deviations.push(0);
        }
        if (chain.points[0] && sameExactPoint(chain.points[0], exactNext)) {
          chain.vertices.push([x, y, 0]);
          finishChain();
        }
      }
    }
    if (region) {
      if (d === 3) error('INVALID_REGION', 'Flashes are not permitted in a region.');
      else if (d === 2) {
        finishContour(command.span);
        contour = [[x, y, 0]];
        contourStart = exactNext;
        contourPoints = [exactNext];
        contourLinear = [];
        contourSegments = [];
      } else if (!point || !contour.length)
        error('INVALID_REGION', 'Region drawing requires an initial move.');
      else {
        if (interpolation === 1 && exactPoint && sameExactPoint(exactPoint, exactNext)) {
          if (options.allowLegacySyntax === false)
            error('INVALID_REGION', 'Region contours cannot contain zero-length draws.');
          else {
            regionNoOps++;
            regionNoOpSpan ??= command.span;
          }
          point = next;
          exactPoint = exactNext;
          continue;
        }
        if (arcs?.every((arc) => arc.sweep === 0)) {
          point = next;
          exactPoint = exactNext;
          continue;
        }
        const vertexIndex = contour.length - 1,
          before = contour[vertexIndex];
        if (!before) {
          error('INVALID_REGION', 'Missing region contour vertex.');
          continue;
        }
        const segment: ContourSegment = {
          vertexIndex,
          before,
          circle: arcCircle,
          interpolation,
          deviationMm: arcDeviationMm,
        };
        const previous = contourPoints.at(-2),
          previousSegment = contourSegments.at(-1);
        if (
          options.allowLegacySyntax !== false &&
          previousSegment &&
          reverseSegments(previousSegment, segment) &&
          previous &&
          sameExactPoint(previous, exactNext)
        ) {
          // Only consecutive exact reverse segments cancel; a real cut-in encloses a
          // boundary between the two traversals and must retain that material/hole.
          contour.length = previousSegment.vertexIndex + 1;
          contour[previousSegment.vertexIndex] = previousSegment.before;
          contourPoints.pop();
          contourLinear.pop();
          contourSegments.pop();
          regionRetraces++;
          regionRetraceSpan ??= command.span;
          point = next;
          exactPoint = exactNext;
          continue;
        }
        contourSegments.push(segment);
        contourLinear.push(!arcs);
        contourPoints.push(exactNext);
        for (const arc of arcs ?? []) {
          const last = contour.at(-1);
          if (last) contour[contour.length - 1] = [last[0], last[1], Math.tan(arc.sweep / 4)];
          if (Math.abs(arc.sweep) > Math.PI * 1.999999) {
            const mid = {
              x: arc.centre.x + arc.radius * Math.cos(arc.startAngle + arc.sweep / 2),
              y: arc.centre.y + arc.radius * Math.sin(arc.startAngle + arc.sweep / 2),
            };
            if (last) contour[contour.length - 1] = [last[0], last[1], Math.tan(arc.sweep / 8)];
            contour.push([mid.x, mid.y, Math.tan(arc.sweep / 8)]);
          }
          contour.push([arc.end.x, arc.end.y, 0]);
        }
        if (!arcs) contour.push([x, y, 0]);
      }
    } else if (d !== 2) {
      if (!aperture) error('MISSING_APERTURE', 'Select a defined aperture before drawing.');
      else {
        let shape: Shape | undefined;
        if (d === 3) {
          try {
            const scale = coordinateScale();
            const origin = mapCoordinate(next, scale);
            const operations = flashAperture(aperture, transform, origin, polarity, limits);
            const record = Object.freeze({
              ...metadata(selected),
              ...(!aperture.block
                ? {
                    flash: Object.freeze({
                      origin: Object.freeze(origin),
                      ...transform,
                    }),
                  }
                : { blockFlashOrigin: Object.freeze(origin) }),
            });
            const place = aperturePointTransform(transform, origin);
            append(
              operations,
              [record],
              aperture.blockPaths?.map((path) =>
                Object.freeze({
                  ...record,
                  blockPath: mapBlockPath(path, ({ x, y }) => place(x, y)),
                }),
              ),
            );
            if (hasCopperDeclaration && frames.at(-1)?.kind !== 'AB') {
              const placement: CopperPlacement = {
                kind: 'flash',
                origin: exactPlotPoint(exactNext, scale),
              };
              for (const { shape } of operations) copperPlacements.set(shape, placement);
            }
          } catch (cause) {
            error(
              cause instanceof Error && /limit|exceed/i.test(cause.message)
                ? 'RESOURCE_LIMIT'
                : 'APERTURE_FAILURE',
              cause instanceof Error ? cause.message : 'Flash failed.',
            );
          }
        } else if (!point) error('MISSING_POSITION', 'D01 requires an initial D02 position.');
        else if (aperture.empty) {
          try {
            append([], [metadata(selected)]);
          } catch (cause) {
            error(
              'APERTURE_FAILURE',
              cause instanceof Error ? cause.message : 'Invalid zero-width draw.',
            );
            continue;
          }
          // Legacy frame guides use dark, straight D01 draws with C,0. Keep each move gap,
          // and keep the guides out of polarity resolution, aperture composition and exports.
          if (
            !arcs &&
            !frames.length &&
            polarity === 'dark' &&
            (point.x !== next.x || point.y !== next.y)
          ) {
            const scale = coordinateScale();
            previewHairlines.push({
              start: mapCoordinate(point, scale),
              end: mapCoordinate(next, scale),
            });
          }
        } else {
          try {
            if (
              !arcs &&
              point.x === next.x &&
              point.y === next.y &&
              polarity === 'dark' &&
              fileAttributes.get('.FileFunction')?.[0] === 'Copper' &&
              diagnostics.length < limits.maxDiagnostics
            )
              diagnostics.push({
                severity: 'warning',
                code: 'POSSIBLE_PAINTED_PAD',
                message: 'Zero-length copper draw. Use D03 if this object is a pad.',
                span: command.span,
              });
            if (aperture.simple?.kind === 'rectangle') {
              if (options.allowLegacySyntax === false)
                throw new Error('Legacy rectangular strokes disabled.');
              diagnostics.push({
                severity: 'warning',
                code: 'LEGACY_RECTANGULAR_STROKE',
                message: 'Deprecated fixed-orientation rectangle sweep.',
                span: command.span,
              });
            }
            if (arcs && arcs.length > 1) {
              const pieces: Exposure[] = arcs.flatMap((arc) => {
                const shape = apertureSweep(
                  aperture,
                  transform,
                  arc.start,
                  arc.end,
                  arc,
                  coordinateScale(),
                  limits,
                );
                return shape ? [{ shape, polarity: 'dark' as const }] : [];
              });
              if (pieces.length) {
                const resolvePieces = (scale: number): Shape => {
                  const scaled =
                    scale === 1
                      ? pieces
                      : pieces.map((piece) => ({
                          ...piece,
                          shape: transformShape(
                            piece.shape,
                            { ...identity, scale },
                            undefined,
                            limits.maxGeometryVertices,
                          ),
                        }));
                  const resolved = resolveExposures(
                    scaled,
                    maxExpandedExposures,
                    undefined,
                    geometryLimits,
                  );
                  const compound: Shape = {
                    kind: 'compound',
                    contours: resolved.contours,
                    approximated: resolved.approximated,
                  };
                  return resolved.approximated
                    ? reconstructible(compound, (factor) => resolvePieces(scale * factor))
                    : compound;
                };
                shape = resolvePieces(1);
              }
            } else
              shape =
                apertureSweep(
                  aperture,
                  transform,
                  point,
                  next,
                  arcs?.[0] ?? null,
                  coordinateScale(),
                  limits,
                ) ?? undefined;
          } catch (cause) {
            error(
              cause instanceof RangeError ? 'RESOURCE_LIMIT' : 'UNSUPPORTED_STROKE',
              cause instanceof Error ? cause.message : 'Invalid aperture sweep.',
            );
          }
        }
        if (shape) {
          try {
            const record = metadata(selected);
            append(
              [{ shape, polarity }],
              [
                arcDraw || routPath !== undefined
                  ? Object.freeze({
                      ...record,
                      ...(arcDraw ? { arcDraw } : {}),
                      ...(routPath !== undefined ? { routPath } : {}),
                    })
                  : record,
              ],
            );
            if (exactPoint && hasCopperDeclaration && frames.at(-1)?.kind !== 'AB') {
              // Compare centreline placement before outlining the cutter or applying whole-image transforms.
              const scale = coordinateScale();
              let fullRadiusSquared: ExactCoordinate | undefined;
              if (arcCircle && sameExactPoint(exactPoint, exactNext)) {
                const dx = subtractExact(exactPoint.x, arcCircle.x);
                const dy = subtractExact(exactPoint.y, arcCircle.y);
                fullRadiusSquared = addExact(multiplyExact(dx, dx), multiplyExact(dy, dy));
              }
              copperPlacements.set(shape, {
                kind: 'draw',
                start: exactPlotPoint(exactPoint, scale),
                end: exactPlotPoint(exactNext, scale),
                ...(sourceArcCentre
                  ? {
                      arc: {
                        centre: exactPlotPoint(sourceArcCentre, scale),
                        clockwise: interpolation === 2,
                        exact: arcCircle !== null,
                        ...(fullRadiusSquared ? { fullRadiusSquared } : {}),
                      },
                    }
                  : {}),
              });
            }
          } catch (cause) {
            error(
              'RESOURCE_LIMIT',
              cause instanceof Error ? cause.message : 'Exposure limit exceeded.',
            );
            break;
          }
        }
      }
    }
    point = next;
    exactPoint = exactNext;
  }
  if (!format || !units) {
    const location = parseResult.commands.at(-1)?.span;
    diagnostics.push({
      severity: 'error',
      code: 'MISSING_STATE',
      message:
        'Gerber requires units and format; headerless Standard Gerber needs explicit standardGerber configuration with an external aperture wheel.',
      ...(location ? { span: location } : {}),
    });
  }
  if (frames.length)
    diagnostics.push({
      severity: 'error',
      code: 'UNCLOSED_BLOCK',
      message: 'An aperture block or repeat remains unclosed.',
    });
  onProgress?.({
    stage: 'Interpreting commands',
    completed: commandsProcessed,
    total: parseResult.commands.length,
  });
  let geometry: GeometryDocument | null = null;
  if (!diagnostics.some((d) => d.severity === 'error')) {
    try {
      const postTransform = { ...identity, rotation: imageRotation };
      // Apply whole-image offset to world-mm exposures before rotating about the board origin.
      const transformed =
        imageRotation !== 0 || imageOffset.x !== 0 || imageOffset.y !== 0
          ? exposures.map((e) => ({
              ...e,
              shape: transformShape(
                transformShape(e.shape, identity, imageOffset, limits.maxGeometryVertices),
                postTransform,
                undefined,
                limits.maxGeometryVertices,
              ),
            }))
          : exposures;
      geometry = resolveExposures(transformed, maxExpandedExposures, onProgress, geometryLimits);
      if (negativeImage) {
        const frame = options.negativeImageBoundsMm;
        if (!frame) {
          diagnostics.push({
            severity: 'error',
            code: 'NEGATIVE_IMAGE_BOUNDS_REQUIRED',
            message:
              'IPNEG has an unbounded dark background. Set negativeImageBoundsMm to the explicit finite world-mm export frame.',
          });
          geometry = null;
        } else {
          // Complement the complete positive LP sequence; this also crops restorations to the frame.
          const background: Shape = {
            kind: 'rectangle',
            centre: { x: (frame.min.x + frame.max.x) / 2, y: (frame.min.y + frame.max.y) / 2 },
            width: frame.max.x - frame.min.x,
            height: frame.max.y - frame.min.y,
          };
          const operations: Exposure[] = [{ shape: background, polarity: 'dark' }];
          if (geometry.contours.length)
            operations.push({
              shape: {
                kind: 'compound',
                contours: geometry.contours,
                approximated: geometry.approximated,
              },
              polarity: 'clear',
            });
          geometry = resolveExposures(operations, maxExpandedExposures, onProgress, geometryLimits);
        }
      }
      if (geometry) {
        const angle = (imageRotation * Math.PI) / 180;
        const cos = Math.cos(angle),
          sin = Math.sin(angle);
        // Whole-image offset precedes rotation, as for the authoritative exposures.
        const imagePoint = (point: PointMm): PointMm => ({
          x: (point.x + imageOffset.x) * cos - (point.y + imageOffset.y) * sin,
          y: (point.x + imageOffset.x) * sin + (point.y + imageOffset.y) * cos,
        });
        const scale = coordinateScale();
        const profilePaths =
          !negativeImage && Math.abs(scale.x) === Math.abs(scale.y)
            ? profiles.map(({ vertices, offset }) =>
                vertices.slice(0, -1).map(([x, y, bulge]): Vertex => {
                  const point = imagePoint({
                    x: x * scale.x + offset.x,
                    y: y * scale.y + offset.y,
                  });
                  return [point.x, point.y, bulge * Math.sign(scale.x * scale.y)];
                }),
              )
            : [];
        geometry = freezeGeometry({
          ...geometry,
          negativeImage,
          ...(profilePaths.length ? { gerberProfilePaths: profilePaths } : {}),
          ...(!negativeImage && previewHairlines.length
            ? {
                previewHairlines: previewHairlines.map(({ start, end }) => ({
                  start: imagePoint(start),
                  end: imagePoint(end),
                })),
              }
            : {}),
          sourceOperations: Object.freeze(
            transformed.map((exposure, index) => {
              const metadata = sourceRecords[index];
              if (!metadata) throw new Error('Missing resolved source provenance.');
              return Object.freeze({
                shape: exposure.shape,
                metadata: metadata.flash
                  ? Object.freeze({
                      ...metadata,
                      flash: Object.freeze({
                        ...metadata.flash,
                        origin: Object.freeze(imagePoint(metadata.flash.origin)),
                        rotation: metadata.flash.rotation + imageRotation,
                      }),
                    })
                  : metadata.blockFlashOrigin
                    ? Object.freeze({
                        ...metadata,
                        blockFlashOrigin: Object.freeze(imagePoint(metadata.blockFlashOrigin)),
                        ...(metadata.blockPath
                          ? { blockPath: mapBlockPath(metadata.blockPath, imagePoint) }
                          : {}),
                      })
                    : metadata,
                polarity: exposure.polarity,
              });
            }),
          ),
        });
      }
    } catch (error) {
      geometry = null;
      diagnostics.push({
        severity: 'error',
        code: 'GEOMETRY_FAILURE',
        message: error instanceof Error ? error.message : 'Geometry resolution failed.',
      });
    }
  }
  if (fileAttributes.get('.FileFunction')?.[0] === 'Copper') {
    if (geometry)
      for (const diagnostic of redundantCopperObjects(
        exposures,
        sourceRecords,
        copperPlacements,
        limits.maxDiagnostics - diagnostics.length,
      ))
        diagnostics.push(diagnostic);
    for (const { shape, metadata, polarity } of geometry?.sourceOperations ?? []) {
      if (diagnostics.length >= limits.maxDiagnostics) break;
      if (
        polarity !== 'dark' ||
        !metadata.objectAttributes['.P'] ||
        !(metadata.flash || metadata.blockFlashOrigin) ||
        shape.kind !== 'compound'
      )
        continue;
      let islands = 0;
      for (const boundary of shape.contours) {
        if (boundary.depth % 2 || ++islands < 2) continue;
        diagnostics.push({
          severity: 'warning',
          code: 'POSSIBLE_MULTIPLE_PADS',
          span: metadata.span,
          message: 'Disconnected terminal flash. Use separate flashes for distinct pads.',
        });
        break;
      }
    }
    if (geometry)
      diagnostics.push(
        ...copperPourDiagnostics(geometry, limits.maxDiagnostics - diagnostics.length),
      );
  }
  const profilePaths = geometry?.gerberProfilePaths;
  if (profilePaths && profilePaths.length > 1 && diagnostics.length < limits.maxDiagnostics) {
    try {
      const conflict = conflictingProfilePath(
        profilePaths.map((vertices) => [...vertices, ...vertices.slice(0, 1)]),
      );
      const path = conflict === undefined ? undefined : profiles[conflict];
      if (path)
        diagnostics.push({
          severity: 'warning',
          code: 'MANUFACTURING_PATH',
          span: path.span,
          message: 'Separate profile paths intersect or have less than 1 µm clearance.',
        });
    } catch (cause) {
      diagnostics.push({
        severity: 'warning',
        code: 'MANUFACTURING_PATH',
        message: cause instanceof Error ? cause.message : 'Unable to verify profile paths.',
      });
    }
  }
  if (
    geometry &&
    fileAttributes.get('.FileFunction')?.[0] === 'Profile' &&
    !profiles.length &&
    !diagnostics.some(({ code }) => code === 'MANUFACTURING_PATH') &&
    diagnostics.length < limits.maxDiagnostics
  )
    diagnostics.push({
      severity: 'warning',
      code: 'MANUFACTURING_PATH',
      message: 'The profile file has no closed contour or connected closed tool path.',
    });
  for (const issue of objectIssues(fileAttributes.get('.FileFunction') ?? [], objects)) {
    if (diagnostics.length >= limits.maxDiagnostics) break;
    diagnostics.push({ severity: 'warning', code: 'OBJECT_SEMANTICS', ...issue });
  }
  return {
    parseResult,
    diagnostics,
    sourceUnits: units,
    geometry,
    fileAttributes: snapshot(fileAttributes),
    objects: Object.freeze(objects),
  };
}
