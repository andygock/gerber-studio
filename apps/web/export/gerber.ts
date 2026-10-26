import {
  bulgeArc,
  type Contour,
  type GeometryDocument,
  reverseVertices,
  type Vertex,
} from '@gerber-studio/geometry';
import { combineArtwork } from '../artwork/replacement';

// A Gerber file describes one physical image; union complete layers before emitting clear holes.
export function exportGerberLayers(
  layers: readonly { readonly geometry: GeometryDocument | null; readonly visible: boolean }[],
): string {
  const selected = layers.flatMap((layer) =>
    layer.visible && layer.geometry?.boundsMm ? [layer.geometry] : [],
  );
  if (!selected.length) throw new Error('No visible resolved layers to export.');
  const geometry =
    selected.length === 1
      ? selected[0]
      : combineArtwork(selected.map((geometry) => ({ geometry, polarity: 'dark' })));
  if (!geometry) throw new Error('No resolved artwork.');
  return exportGerber(geometry);
}

// FS66 uses millimetres and 1 nm integer words. Do not silently wrap, clamp or collapse tiny edges.
export function exportGerber(geometry: GeometryDocument): string {
  const coordinate = (value: number) => {
    const integer = Math.round(value * 1_000_000);
    if (!Number.isSafeInteger(integer) || Math.abs(integer) >= 1_000_000_000_000)
      throw new Error('Gerber FS66 coordinate exceeds ±999999.999999 mm.');
    return String(integer === 0 ? 0 : integer);
  };
  const position = (x: number, y: number) => `X${coordinate(x)}Y${coordinate(y)}`;
  const lines = [
    'G04 Gerber Studio resolved artwork; millimetres; 1 nm grid*',
    '%FSLAX66Y66*%',
    '%MOMM*%',
    'G75*',
  ];
  let edges = 0,
    bytes = lines.reduce((sum, line) => sum + line.length + 1, 0);
  const append = (line: string) => {
    bytes += line.length + 1;
    if (bytes > 8_000_000) throw new Error('Gerber export exceeds 8 MB.');
    lines.push(line);
  };
  // Translation keys are evaluated on the same 1 nm grid as output, never on the viewer's
  // matching tolerance. Reversed traversal and cyclic start vertices describe the same boundary;
  // reflection, rotation, scale and different bulges deliberately remain different apertures.
  const normalise = (contour: Extract<Contour, { kind: 'path' }>) => {
    const world = contour.vertices.map(
      ([x, y, bulge]) => [Number(coordinate(x)), Number(coordinate(y)), bulge] as const,
    );
    if (
      world.length < 2 ||
      world.some((a, i) => {
        const b = world[(i + 1) % world.length];
        return !b || (a[0] === b[0] && a[1] === b[1]);
      })
    )
      throw new Error('Gerber boundary collapses on the 1 nm output grid.');
    const first = [...world].sort((a, b) => a[0] - b[0] || a[1] - b[1])[0];
    if (!first) throw new Error('Gerber region has no closed boundary.');
    const relative = world.map(
      ([x, y, bulge]) => [(x - first[0]) / 1e6, (y - first[1]) / 1e6, bulge] as const,
    );
    const rotate = (vertices: readonly Vertex[]) => {
      const index = vertices.findIndex(([x, y]) => x === 0 && y === 0);
      return [...vertices.slice(index), ...vertices.slice(0, index)];
    };
    const a = rotate(relative),
      b = rotate(reverseVertices(relative));
    const keyA = JSON.stringify(a),
      keyB = JSON.stringify(b);
    return {
      key: keyA < keyB ? keyA : keyB,
      vertices: keyA < keyB ? a : b,
      x: first[0] / 1e6,
      y: first[1] / 1e6,
    };
  };
  // Bound recognition before allocating keys/definitions as well as during region emission.
  if (
    geometry.contours.reduce((n, c) => n + (c.kind === 'circle' ? 2 : c.vertices.length), 0) >
    200000
  )
    throw new Error('Gerber export exceeds 200000 edges.');
  const entries = [...geometry.contours]
    .sort((a, b) => a.depth - b.depth)
    .map((contour) => ({
      contour,
      path: contour.kind === 'path' ? normalise(contour) : null,
    }));
  const counts = new Map<string, number>();
  for (const { path } of entries) if (path) counts.set(path.key, (counts.get(path.key) ?? 0) + 1);
  const usesRegions = entries.some(
    ({ path }) =>
      path &&
      ((counts.get(path.key) ?? 0) < 2 ||
        path.vertices.length < 3 ||
        path.vertices.length > 5000 ||
        path.vertices.some((vertex) => vertex[2] !== 0)),
  );
  // Pure flash images need no spare drawing aperture. Region/block output selects a small
  // circular tool only to satisfy readers that require a selected aperture inside regions.
  if (usesRegions) {
    append('%ADD10C,0.001*%');
    append('D10*');
  }
  const apertures = new Map<string, number>();
  let nextDcode = usesRegions ? 11 : 10;
  const region = (vertices: readonly Vertex[]) => {
    const first = vertices[0];
    if (!first || vertices.length < 2) throw new Error('Gerber region has no closed boundary.');
    append('G36*');
    append(`${position(first[0], first[1])}D02*`);
    for (const [index, start] of vertices.entries()) {
      if (++edges > 200_000) throw new Error('Gerber export exceeds 200000 edges.');
      const end = vertices[(index + 1) % vertices.length];
      if (!end) throw new Error('Missing Gerber boundary endpoint.');
      if (position(start[0], start[1]) === position(end[0], end[1]))
        throw new Error('Gerber boundary collapses on the 1 nm output grid.');
      if (start[2]) {
        const arc = bulgeArc(start, end);
        append(
          `${arc.sweep > 0 ? 'G03' : 'G02'}${position(end[0], end[1])}I${coordinate(arc.centre.x - start[0])}J${coordinate(arc.centre.y - start[1])}D01*`,
        );
      } else append(`G01${position(end[0], end[1])}D01*`);
    }
    append('G37*');
  };
  // Definitions precede image objects. A block contains one dark boundary; the image polarity
  // at each flash supplies its material/hole role, preserving depth-ordered island restoration.
  for (const { contour, path } of entries) {
    if (contour.kind === 'circle') {
      // A flash validates its full footprint, not only its placement centre.
      for (const value of [
        contour.centre.x - contour.radius,
        contour.centre.x + contour.radius,
        contour.centre.y - contour.radius,
        contour.centre.y + contour.radius,
      ])
        coordinate(value);
    }
    const diameter = contour.kind === 'circle' ? Math.round(contour.radius * 2e6) / 1e6 : null;
    if (diameter !== null && (!(diameter > 0) || !Number.isFinite(diameter)))
      throw new Error('Gerber circle collapses on the 1 nm output grid.');
    const key =
      diameter !== null
        ? `circle:${diameter}`
        : path && (counts.get(path.key) ?? 0) > 1
          ? path.key
          : null;
    if (key === null || apertures.has(key)) continue;
    const dcode = nextDcode++;
    apertures.set(key, dcode);
    if (diameter !== null) append(`%ADD${dcode}C,${diameter.toFixed(6)}*%`);
    else if (
      path &&
      path.vertices.length >= 3 &&
      path.vertices.length <= 5000 &&
      path.vertices.every((v) => v[2] === 0)
    ) {
      // Outline macros have wider reader support than aperture blocks. The repeated first vertex
      // closes the macro explicitly; signed winding does not create an implicit hole.
      const closed = [...path.vertices, path.vertices[0] as Vertex];
      append(
        `%AMSHAPE${dcode}*4,1,${path.vertices.length},${closed.flatMap(([x, y]) => [x.toFixed(6), y.toFixed(6)]).join(',')},0*%`,
      );
      append(`%ADD${dcode}SHAPE${dcode}*%`);
    } else if (path) {
      append(`%ABD${dcode}*%`);
      append('%LPD*%');
      append('D10*');
      region(path.vertices);
      append('%AB*%');
    }
  }
  // Sibling material boundaries have disjoint interiors. Depth order restores islands after clear holes.
  // This applies to regions and flashes alike; historical source commands are never reused after edits.
  for (const { contour, path } of entries) {
    append(contour.depth % 2 ? '%LPC*%' : '%LPD*%');
    const key =
      contour.kind === 'circle' ? `circle:${Math.round(contour.radius * 2e6) / 1e6}` : path?.key;
    const dcode = key === undefined ? undefined : apertures.get(key);
    if (dcode !== undefined) {
      append(`D${dcode}*`);
      append(
        `${position(contour.kind === 'circle' ? contour.centre.x : (path?.x ?? 0), contour.kind === 'circle' ? contour.centre.y : (path?.y ?? 0))}D03*`,
      );
    } else if (contour.kind === 'path') {
      append('D10*');
      region(contour.vertices);
    }
  }
  append('M02*');
  return `${lines.join('\n')}\n`;
}
