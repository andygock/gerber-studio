import type { BoundsMm, PointMm } from '@gerber-studio/shared';
import {
  type Camera,
  fitCamera,
  screenToWorld,
  type Viewport,
  worldToScreen,
} from '../viewer/camera';
import {
  type LeaderLine,
  leaderCrossesBounds,
  leadersCross,
  type mapRouteObstacles,
  routeArtworkCrossings,
} from './leader-routing';
import type { Centroid } from './model';
import type { CentroidEmphasis } from './overlay';

export type MapLeaderLayout = 'obstacle-aware' | 'straight';
export const defaultMapLeaderLayout: MapLeaderLayout = 'straight';

const margin = 8;
const gap = 12;
const landing = 12;
const labelGap = 4;
const rowHeight = 17;
const verticalLabelGap = 9;
const columnPitch = 80;
const routeNeighbourhood = 96;
const selectedColour = '#ffd166';
const hoverColour = '#8ee1bf';
const flashColour = '#fff5bc';

export function fitCentroidMap(bounds: BoundsMm, viewport: Viewport, gutter = 100): Camera {
  // The normal fit already adds 24 px of padding. Reserve extra space for vertical landings
  // and horizontal text above and below the board, including the overflow message at the top.
  const width = Math.max(50, viewport.width - 2 * Math.min(gutter, viewport.width / 4));
  const height = Math.max(50, viewport.height - 2 * Math.min(36, viewport.height / 4));
  return fitCamera(bounds, { width, height });
}

// Exports size and paginate for the two side rails alone, even on very narrow boards.
export const minimumMapHeight = (count: number) => 2 * margin + Math.ceil(count / 2) * rowHeight;
export const mapCalloutCapacity = (height: number) =>
  2 * Math.max(1, Math.floor((height - 2 * margin) / rowHeight));

interface MapCallout {
  readonly point: Centroid;
  readonly leader: readonly [PointMm, PointMm, PointMm];
  readonly arrow: readonly [PointMm, PointMm, PointMm];
  readonly label: string;
  readonly labelPosition: PointMm;
  readonly labelWidth: number;
  readonly labelAlign: 'left' | 'center' | 'right';
  readonly colour: string;
}

interface CalloutRail {
  // The fixed axis points out from the artwork. Slots vary along the other screen axis.
  readonly axis: 'x' | 'y';
  readonly edge: number;
  readonly outward: -1 | 1;
  readonly labelEdge: number;
  readonly labelWidth: number;
  readonly labelAlign: MapCallout['labelAlign'];
  readonly compactSpan: readonly [number, number];
  readonly slots: number[];
}

const railPoint = (axis: CalloutRail['axis'], fixed: number, slot: number): PointMm =>
  axis === 'x' ? { x: fixed, y: slot } : { x: slot, y: fixed };

function labelBounds({ x, y }: PointMm, width: number, align: MapCallout['labelAlign']): BoundsMm {
  const left = x - width * (align === 'center' ? 0.5 : align === 'right' ? 1 : 0);
  return {
    min: { x: left, y: y - rowHeight / 2 },
    max: { x: left + width, y: y + rowHeight / 2 },
  };
}

interface MapTarget {
  readonly point: Centroid;
  readonly target: PointMm;
  readonly worldTarget: PointMm;
  readonly label: string;
  readonly colour: string;
}

interface MapRoute {
  readonly target: MapTarget;
  readonly rail: CalloutRail;
  readonly slot: number;
  readonly shaft: LeaderLine;

  readonly landing: LeaderLine;
  readonly labelPosition: PointMm;
  readonly text: BoundsMm;
  readonly artworkCost: number;
  readonly distance: number;
}

type RouteFootprint = Pick<MapRoute, 'shaft' | 'landing' | 'text'>;

function routeConflict(a: RouteFootprint, b: RouteFootprint) {
  const crossesLeader =
    leadersCross(a.shaft, b.shaft) ||
    leadersCross(a.shaft, b.landing) ||
    leadersCross(a.landing, b.shaft) ||
    leadersCross(a.landing, b.landing);
  const blocksLabel =
    leaderCrossesBounds(a.shaft, b.text) ||
    leaderCrossesBounds(a.landing, b.text) ||
    leaderCrossesBounds(b.shaft, a.text) ||
    leaderCrossesBounds(b.landing, a.text);
  return 6 * Number(crossesLeader) + 12 * Number(blocksLabel);
}

function improveRouteAssignments(
  routes: MapRoute[],
  makeRoute: (target: MapTarget, rail: CalloutRail, slot: number) => MapRoute,
) {
  // A late callout may have only occupied slots worth using. Exchange conflicting routes
  // when the pair's combined cost falls, including their effects on surrounding leaders.
  // Bound both the search window and the number of swap evaluations on dense maps.
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    for (const [index, first] of routes.entries()) {
      let attempts = 0;
      for (const [offset, second] of routes
        .slice(index + 1, index + 1 + routeNeighbourhood)
        .entries()) {
        // Preserve the selected callouts' priority over temporary hover callouts.
        if (first.target.colour !== second.target.colour) continue;
        const before = routeConflict(first, second);
        if (!before) continue;
        if (attempts++ >= 4) break;

        const swappedFirst = makeRoute(first.target, second.rail, second.slot);
        const swappedSecond = makeRoute(second.target, first.rail, first.slot);
        const otherIndex = index + 1 + offset;
        let change =
          swappedFirst.artworkCost +
          swappedSecond.artworkCost -
          first.artworkCost -
          second.artworkCost;
        change += routeConflict(swappedFirst, swappedSecond) - before;
        const start = Math.max(0, index - routeNeighbourhood);
        const end = otherIndex + 1 + routeNeighbourhood;
        for (const [neighbour, route] of routes.slice(start, end).entries()) {
          const neighbourIndex = start + neighbour;
          if (neighbourIndex === index || neighbourIndex === otherIndex) continue;
          change += routeConflict(swappedFirst, route) + routeConflict(swappedSecond, route);
          change -= routeConflict(first, route) + routeConflict(second, route);
        }
        const savedDistance =
          first.distance + second.distance - swappedFirst.distance - swappedSecond.distance;
        if (change > 0 || (change === 0 && savedDistance <= 1e-6)) continue;

        routes[index] = swappedFirst;
        routes[otherIndex] = swappedSecond;
        improved = true;
        break;
      }
    }
    if (!improved) break;
  }
}

// Slots stay sorted as routes move between rails. Binary search avoids scanning
// very tall SVG exports just to find a handful of nearby free rows.
function slotIndex(slots: readonly number[], position: number) {
  let lower = 0;
  let upper = slots.length;
  while (lower < upper) {
    const mid = Math.floor((lower + upper) / 2);
    if ((slots[mid] ?? Infinity) < position) lower = mid + 1;
    else upper = mid;
  }
  return lower;
}

// Give blocked leaders a second choice after every target has claimed a slot. Search
// nearby vacant landings as well as the current one. A strict improvement keeps the
// result stable, and the bounded neighbourhood limits work on large selection sets.
function refineBlockedRoutes(
  routes: MapRoute[],
  makeRoute: (target: MapTarget, rail: CalloutRail, slot: number) => MapRoute,
  camera: Camera,
  viewport: Viewport,
  obstacles: ReturnType<typeof mapRouteObstacles>,
  rails: CalloutRail[],
) {
  const clearance = 2 / camera.pixelsPerMm;
  const overflow = (rail: CalloutRail, slot: number) =>
    Math.ceil(Math.max(0, rail.compactSpan[0] - slot, slot - rail.compactSpan[1]) / rowHeight);
  for (const [index, original] of routes.entries()) {
    const neighbours = routes
      .slice(Math.max(0, index - routeNeighbourhood), index + routeNeighbourhood + 1)
      .filter((other) => other !== original);
    const conflicts = (route: MapRoute) =>
      neighbours.reduce((sum, other) => sum + routeConflict(route, other), route.artworkCost);
    let best = original;
    let bestCost = conflicts(original);
    // A clear but long shaft can still hide board detail. Revisit it when a much
    // nearer rail is available, leaving short, clear leaders untouched.
    if (
      !bestCost &&
      !rails.some(
        (rail) =>
          original.distance > 100 &&
          Math.abs(rail.edge - original.target.target[rail.axis]) + 40 < original.distance,
      )
    )
      continue;
    const consider = (route: MapRoute) => {
      const cost = conflicts(route);
      if (cost < bestCost || (cost === bestCost && route.distance < best.distance - 1e-6)) {
        best = route;
        bestCost = cost;
      }
    };
    const baseline = makeRoute(original.target, original.rail, original.slot);
    consider(baseline);
    const candidates = [baseline];
    for (const rail of rails) {
      const along = rail.axis === 'x' ? original.target.target.y : original.target.target.x;
      const probe = Math.max(rail.compactSpan[0], Math.min(rail.compactSpan[1], along));
      const centre = slotIndex(rail.slots, probe);
      const nearby = rail.slots
        .slice(Math.max(0, centre - 4), centre + 4)
        .filter((slot) => overflow(rail, slot) <= overflow(original.rail, original.slot))
        .sort((a, b) => Math.abs(a - along) - Math.abs(b - along))
        .slice(0, 4);
      for (const slot of nearby) {
        const direct = makeRoute(original.target, rail, slot);
        consider(direct);
        candidates.push(direct);
      }
    }
    // Move the existing elbow rather than inserting more vertices. Sample both sides
    // of the direct line and the corners of the first blocking pads. Screen-space
    // offsets keep clearance consistent as the user zooms.
    candidates.sort((a, b) => a.distance - b.distance);
    for (const route of [baseline, ...candidates.filter((r) => r !== baseline).slice(0, 5)]) {
      const tip = route.target.target;
      const end = route.landing[1];
      const dx = end.x - tip.x;
      const dy = end.y - tip.y;
      const span = Math.hypot(dx, dy);
      if (span < 8 || (!bestCost && span >= best.distance)) continue;
      const worldEnd = screenToWorld(end, camera, viewport);
      const blockers: BoundsMm[] = [];
      routeArtworkCrossings(obstacles, [route.target.worldTarget, worldEnd], clearance, blockers);
      const tryElbow = (elbow: PointMm) => {
        const axis = route.rail.axis;
        if (
          elbow.x < 0 ||
          elbow.y < 0 ||
          elbow.x > viewport.width ||
          elbow.y > viewport.height ||
          (elbow[axis] - tip[axis]) * route.rail.outward < 0 ||
          (end[axis] - elbow[axis]) * route.rail.outward < 0
        )
          return;
        const first = Math.hypot(elbow.x - tip.x, elbow.y - tip.y);
        const second = Math.hypot(end.x - elbow.x, end.y - elbow.y);
        // Very short legs and acute switchbacks read as hooks. Keep the approach
        // on the board side of the label and penalise unnecessary extra line length.
        if (
          Math.min(first, second) < 4 ||
          (elbow.x - tip.x) * (end.x - elbow.x) + (elbow.y - tip.y) * (end.y - elbow.y) <
            -0.35 * first * second
        )
          return;
        const distance =
          route.distance -
          Math.hypot(route.shaft[1].x - tip.x, route.shaft[1].y - tip.y) +
          first +
          second -
          landing +
          6;
        if (!bestCost && distance >= best.distance) return;
        const worldElbow = screenToWorld(elbow, camera, viewport);
        const artworkCost =
          2 *
          (routeArtworkCrossings(
            obstacles,
            [route.target.worldTarget, worldElbow],
            clearance,
            undefined,
            route.target.worldTarget,
            camera.pixelsPerMm,
          ) +
            routeArtworkCrossings(
              obstacles,
              [worldElbow, worldEnd],
              clearance,
              undefined,
              route.target.worldTarget,
              camera.pixelsPerMm,
            ));
        if (artworkCost > bestCost) return;
        consider({ ...route, shaft: [tip, elbow], landing: [elbow, end], artworkCost, distance });
      };
      tryElbow({ x: tip.x, y: end.y });
      tryElbow({ x: end.x, y: tip.y });
      for (const box of blockers) {
        const lower = worldToScreen(box.min, camera, viewport);
        const upper = worldToScreen(box.max, camera, viewport);
        for (const x of [lower.x - 4, upper.x + 4])
          for (const y of [lower.y + 4, upper.y - 4, (lower.y + upper.y) / 2]) tryElbow({ x, y });
      }
      for (const t of [0.2, 0.5, 0.8]) {
        for (const offset of [-48, -32, -24, -16, -8, 8, 16, 24, 32, 48]) {
          tryElbow({
            x: tip.x + t * dx - (offset * dy) / span,
            y: tip.y + t * dy + (offset * dx) / span,
          });
        }
      }
    }
    if (best.rail !== original.rail || best.slot !== original.slot) {
      best.rail.slots.splice(best.rail.slots.indexOf(best.slot), 1);
      original.rail.slots.splice(slotIndex(original.rail.slots, original.slot), 0, original.slot);
    }
    routes[index] = best;
  }
}

function groupPairCost(route: MapRoute, other: MapRoute) {
  const cost = 60 * routeConflict(route, other);
  if (route.rail !== other.rail) return cost;
  const axis = route.rail.axis === 'x' ? 'y' : 'x';
  // Preserve the visual order along a shared margin, including bent paths
  // which could skirt each other yet still send the reader to the wrong row.
  return (
    cost +
    ((route.slot - other.slot) * (route.target.target[axis] - other.target.target[axis]) < 0
      ? 45
      : 0)
  );
}

function groupRouteCost(route: MapRoute, neighbours: readonly MapRoute[]) {
  // All terms are in display units. A single close brush can justify a short
  // detour; a line running the width of the board needs a larger benefit.
  return neighbours.reduce(
    (cost, other) => cost + groupPairCost(route, other),
    route.distance + 13 * route.artworkCost,
  );
}

// The discrete slots guarantee capacity. Once all labels have a place, small
// groups can slide along the rails without sacrificing the space of a neighbour.
function alignGroupLeaders(
  routes: MapRoute[],
  rails: readonly CalloutRail[],
  limits: ReadonlyMap<CalloutRail, readonly [number, number]>,
  makeRoute: (target: MapTarget, rail: CalloutRail, slot: number) => MapRoute,
  drawingElbow?: (route: MapRoute) => MapRoute | undefined,
) {
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (let step = 0; step < routes.length; step++) {
      const index = pass === 0 ? routes.length - 1 - step : step;
      const current = routes[index];
      if (!current) continue;
      const neighbours = routes.filter((other) => other !== current);
      let best = current;
      let bestScore = groupRouteCost(current, neighbours);
      for (const rail of rails) {
        const range = limits.get(rail);
        if (!range) continue;
        const along = rail.axis === 'x' ? current.target.target.y : current.target.target.x;
        const low = Math.max(range[0], rail.compactSpan[0]);
        const high = Math.min(range[1], rail.compactSpan[1]);
        if (low > high) continue;
        const projection = Math.max(low, Math.min(high, along));
        const pitch = rail.axis === 'x' ? rowHeight : rail.labelWidth + 2 * labelGap;
        const occupants = neighbours.filter((other) => other.rail === rail);
        const positions = new Set([projection]);
        // Try board-aligned exits, including positions tight against a neighbouring
        // label. Fractional offsets can clear a pad that straddles a regular slot.
        for (const fraction of [-2, -1, -0.5, -0.25, 0.25, 0.5, 1, 2])
          positions.add(projection + pitch * fraction);
        for (const other of occupants) {
          if (Math.abs(other.slot - projection) > 3 * pitch) continue;
          positions.add(other.slot - pitch);
          positions.add(other.slot + pitch);
        }
        for (const slot of positions) {
          if (
            slot < low ||
            slot > high ||
            occupants.some((other) => Math.abs(other.slot - slot) < pitch - 1e-6)
          )
            continue;
          const direct = makeRoute(current.target, rail, slot);
          const bent = drawingElbow?.(direct);
          for (const candidate of bent ? [direct, bent] : [direct]) {
            const candidateScore = groupRouteCost(candidate, neighbours);
            if (candidateScore >= bestScore - 1e-6) continue;
            best = candidate;
            bestScore = candidateScore;
          }
        }
      }
      if (best !== current) {
        routes[index] = best;
        moved = true;
      }
    }
    // A pair of occupied rows can block both individual moves. Price their
    // exchange together, counting the mutual conflict once and checking both
    // new shafts against all other leaders before accepting the exchange.
    for (const [i, first] of routes.entries()) {
      for (let j = i + 1; j < routes.length; j++) {
        const second = routes[j];
        if (
          !second ||
          first.target.colour !== second.target.colour ||
          (first.rail === second.rail && Math.abs(first.slot - second.slot) > 3 * columnPitch)
        )
          continue;
        const newFirst = makeRoute(first.target, second.rail, second.slot);
        const newSecond = makeRoute(second.target, first.rail, first.slot);
        const others = routes.filter((other) => other !== first && other !== second);
        const pairCost = (a: MapRoute, b: MapRoute) =>
          groupRouteCost(a, others) + groupRouteCost(b, others) + groupPairCost(a, b);
        if (pairCost(newFirst, newSecond) >= pairCost(first, second) - 1e-6) continue;
        routes[i] = newFirst;
        routes[j] = newSecond;
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }
}

function calloutRails(
  bounds: BoundsMm,
  camera: Camera,
  viewport: Viewport,
  minimumColumnLabelWidth: number,
  adaptivePitch: number,
): CalloutRail[] {
  const bottomLeft = worldToScreen(bounds.min, camera, viewport);
  const topRight = worldToScreen(bounds.max, camera, viewport);
  const capacity = mapCalloutCapacity(viewport.height) / 2;
  const firstRow = Math.max(margin + 4, viewport.height / 2 - Math.floor(capacity / 2) * rowHeight);
  const left = Math.min(bottomLeft.x - gap, viewport.width - margin);
  const right = Math.max(topRight.x + gap, margin);
  const leftLabel = left - landing - labelGap;
  const rightLabel = right + landing + labelGap;
  const rails: CalloutRail[] = [];
  for (const outward of [-1, 1] as const) {
    const labelEdge = outward < 0 ? leftLabel : rightLabel;
    const labelWidth = (outward < 0 ? labelEdge : viewport.width - labelEdge) - margin;
    if (labelWidth >= 20) {
      rails.push({
        axis: 'x',
        edge: outward < 0 ? left : right,
        outward,
        labelEdge,
        labelWidth,
        labelAlign: outward < 0 ? 'right' : 'left',
        compactSpan: [topRight.y - rowHeight, bottomLeft.y + rowHeight],
        slots: Array.from({ length: capacity }, (_, index) => firstRow + index * rowHeight),
      });
    }
  }

  // Top and bottom columns sit between the side text areas. This leaves the corner text
  // areas disjoint without sacrificing any of the side rows used by dense maps.
  const start = Math.max(margin, leftLabel);
  const span = Math.min(viewport.width - margin, rightLabel) - start;
  const columnPadding = 2 * labelGap;
  if (span < minimumColumnLabelWidth + columnPadding) return rails;
  const columns = Math.max(
    1,
    Math.floor(
      span /
        Math.max(
          span >= 4 * columnPitch ? adaptivePitch : columnPitch,
          minimumColumnLabelWidth + columnPadding,
        ),
    ),
  );
  const pitch = span / columns;
  for (const outward of [-1, 1] as const) {
    const edge =
      outward < 0
        ? Math.min(topRight.y - gap, viewport.height - margin)
        : Math.max(bottomLeft.y + gap, margin);
    const labelEdge = edge + outward * (landing + verticalLabelGap);
    if (labelEdge < margin + rowHeight || labelEdge > viewport.height - margin - rowHeight / 2)
      continue;
    rails.push({
      axis: 'y',
      edge,
      outward,
      labelEdge,
      labelWidth: pitch - columnPadding,
      labelAlign: 'center',
      compactSpan: [start, start + span],
      slots: Array.from({ length: columns }, (_, index) => start + (index + 0.5) * pitch),
    });
  }
  return rails;
}

// Preview and vector exports share screen-space routing and exact centroid endpoints.
export function layoutCentroidMap(
  highlights: ReadonlyMap<Centroid, CentroidEmphasis>,
  bounds: BoundsMm,
  camera: Camera,
  viewport: Viewport,
  obstacles: ReturnType<typeof mapRouteObstacles> = null,
  minimumColumnLabelWidth = 20,
  layout: MapLeaderLayout = defaultMapLeaderLayout,
  fixedCallouts: readonly MapCallout[] = [],
): { callouts: readonly MapCallout[]; omitted: number } {
  if (!highlights.size) return { callouts: [], omitted: 0 };
  // On wide boards short designators can occupy narrower columns. More entry
  // angles let leaders reach the clear channels between neighbouring footprints.
  let pitch = columnPitch;
  if (obstacles) {
    pitch = 32;
    for (const point of highlights.keys())
      pitch = Math.max(pitch, point.designator.length * 9 + 12);
  }
  const rails = calloutRails(bounds, camera, viewport, minimumColumnLabelWidth, pitch);
  if (!rails.length) return { callouts: [], omitted: highlights.size };

  // Temporary callouts may use spare space around a selected layout. The selected
  // leaders are fixed obstacles, including labels that have slid off the slot grid.
  const fixedRoutes = fixedCallouts.map(
    ({ arrow, leader: [, elbow, end], labelPosition, labelWidth, labelAlign }): RouteFootprint => ({
      shaft: [arrow[0], elbow],
      landing: [elbow, end],
      text: labelBounds(labelPosition, labelWidth, labelAlign),
    }),
  );
  const targets = [...highlights]
    .map(([point, emphasis]) => ({
      point,
      target: worldToScreen(point.position, camera, viewport),
      worldTarget: point.position,
      label: point.designator,
      colour: emphasis === 'hover' ? hoverColour : selectedColour,
    }))
    .sort(
      (a, b) =>
        Number(a.colour === hoverColour) - Number(b.colour === hoverColour) ||
        a.target.y - b.target.y ||
        a.target.x - b.target.x,
    );
  const makeRoute = (target: MapTarget, rail: CalloutRail, slot: number): MapRoute => {
    const elbow = railPoint(rail.axis, rail.edge, slot);
    const end = railPoint(rail.axis, rail.edge + rail.outward * landing, slot);
    const labelPosition = railPoint(rail.axis, rail.labelEdge, slot);
    const along = rail.axis === 'x' ? target.target.y : target.target.x;
    return {
      target,
      rail,
      slot,
      shaft: [target.target, elbow],
      landing: [elbow, end],
      labelPosition,
      text: labelBounds(labelPosition, rail.labelWidth, rail.labelAlign),
      artworkCost:
        2 *
        routeArtworkCrossings(
          obstacles,
          [target.worldTarget, screenToWorld(elbow, camera, viewport)],
          2 / camera.pixelsPerMm,
          undefined,
          target.worldTarget,
          camera.pixelsPerMm,
        ),
      distance:
        Math.hypot(elbow.x - target.target.x, elbow.y - target.target.y) +
        0.3 * Math.abs(slot - along),
    };
  };

  // A 45-degree shaft followed by a level (or vertical) landing gives the
  // flexible engine a conventional drafting alternative at a newly slid label.
  const drawingElbow = (route: MapRoute): MapRoute | undefined => {
    const axis = route.rail.axis;
    const along = axis === 'x' ? 'y' : 'x';
    const tip = route.target.target;
    const end = route.landing[1];
    const offset = Math.abs(end[along] - tip[along]);
    const tail = (end[axis] - tip[axis]) * route.rail.outward - offset;
    if (offset < 4 || tail < 4) return;
    const elbow = railPoint(axis, tip[axis] + route.rail.outward * offset, end[along]);
    const worldElbow = screenToWorld(elbow, camera, viewport);
    const hitCost = (line: LeaderLine) =>
      routeArtworkCrossings(
        obstacles,
        line,
        2 / camera.pixelsPerMm,
        undefined,
        route.target.worldTarget,
        camera.pixelsPerMm,
      );
    return {
      ...route,
      shaft: [tip, elbow],
      landing: [elbow, end],
      artworkCost:
        2 *
        (hitCost([route.target.worldTarget, worldElbow]) +
          hitCost([worldElbow, screenToWorld(end, camera, viewport)])),
      distance: Math.SQRT2 * offset + tail - landing + 0.3 * offset + 4,
    };
  };
  // Save the original rail ends before assignment consumes the available slots.
  const limits = new Map(
    rails.map((rail) => [rail, [rail.slots[0] ?? 0, rail.slots.at(-1) ?? 0] as const]),
  );
  const routes: MapRoute[] = [];
  for (const target of targets) {
    // Prefer slots within the artwork's span and one extra row. Once those fill, use the
    // nearest overflow band. Score crossings within each band so a distant clear row cannot
    // pull a callout away from the board. The bounded slot search keeps dense maps responsive.
    const recentRoutes = routes.slice(-routeNeighbourhood);
    let best: { route: MapRoute; index: number; overlap: number; overflow: number } | undefined;
    for (const rail of rails) {
      const along = rail.axis === 'x' ? target.target.y : target.target.x;
      const [min, max] = rail.compactSpan;
      const probe = Math.max(min, Math.min(max, along));
      const lower = slotIndex(rail.slots, probe);
      const first = Math.max(0, lower - 6);
      const last = Math.min(rail.slots.length - 1, lower + 6);
      for (let index = first; index <= last; index++) {
        const slot = rail.slots[index];
        if (slot === undefined) continue;
        const overflow = Math.ceil(Math.max(0, min - slot, slot - max) / rowHeight);
        if (best && overflow > best.overflow) continue;
        const route = makeRoute(target, rail, slot);
        const { min: lowerText, max: upperText } = route.text;
        if (
          fixedRoutes.some(
            ({ text }) =>
              lowerText.x < text.max.x &&
              upperText.x > text.min.x &&
              lowerText.y < text.max.y &&
              upperText.y > text.min.y,
          )
        )
          continue;
        const overlap = recentRoutes.reduce(
          (score, other) => score + routeConflict(route, other),
          fixedRoutes.reduce(
            (score, other) => score + routeConflict(route, other),
            route.artworkCost,
          ),
        );
        if (
          !best ||
          overflow < best.overflow ||
          overlap < best.overlap ||
          (overlap === best.overlap && route.distance < best.route.distance)
        )
          best = { route, index, overlap, overflow };
      }
    }
    if (best) {
      best.route.rail.slots.splice(best.index, 1);
      routes.push(best.route);
    }
  }

  // The refinement passes operate on movable routes and do not score fixed callouts.
  if (!fixedRoutes.length) improveRouteAssignments(routes, makeRoute);
  if (!fixedRoutes.length && layout === 'obstacle-aware') {
    refineBlockedRoutes(routes, makeRoute, camera, viewport, obstacles, rails);
    // A later reroute can open a channel for an earlier leader. Keep the extra
    // relaxation pass to selections small enough to score every neighbour.
    if (routes.length > 1 && routes.length <= routeNeighbourhood)
      refineBlockedRoutes(routes, makeRoute, camera, viewport, obstacles, rails);
  }
  // Limit continuous placement to groups where every pair can be checked and
  // distinct target positions give us a meaningful ordering along each rail.
  if (
    !fixedRoutes.length &&
    obstacles &&
    routes.length >= 2 &&
    routes.length <= 64 &&
    routes.some(
      (route) =>
        route.target.target.x !== routes[0]?.target.target.x ||
        route.target.target.y !== routes[0]?.target.target.y,
    )
  )
    alignGroupLeaders(
      routes,
      rails,
      limits,
      makeRoute,
      layout === 'obstacle-aware' ? drawingElbow : undefined,
    );
  const callouts = routes.map(
    ({
      target: { point, target, label, colour },
      rail,
      shaft: [, elbow],
      landing: [, end],
      labelPosition,
    }): MapCallout => {
      // A closed arrowhead points at the exact centroid, in the direction of the diagonal.
      const angle = Math.atan2(elbow.y - target.y, elbow.x - target.x);
      const length = Math.min(8, Math.hypot(elbow.x - target.x, elbow.y - target.y) / 2);
      const wing = (offset: number): PointMm => ({
        x: target.x + length * Math.cos(angle + offset),
        y: target.y + length * Math.sin(angle + offset),
      });
      const left = wing(-0.33);
      const right = wing(0.33);
      // The shaft meets the back edge so it cannot show through an outlined arrowhead.
      const base = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
      return {
        point,
        leader: [base, elbow, end],
        arrow: [target, left, right],
        label,
        labelPosition,
        labelWidth: rail.labelWidth,
        labelAlign: rail.labelAlign,
        colour,
      };
    },
  );
  return { callouts, omitted: targets.length - callouts.length };
}

export function drawCentroidMap(
  context: CanvasRenderingContext2D,
  { callouts, omitted }: ReturnType<typeof layoutCentroidMap>,
  viewport: Viewport,
  hovered?: ReadonlySet<Centroid>,
  flash = false,
) {
  if (!callouts.length && !omitted) return;
  context.save();
  context.font = '11px sans-serif';
  context.textBaseline = 'middle';
  context.lineCap = 'butt';
  context.lineJoin = 'round';
  for (const callout of callouts) {
    const { point, leader, arrow, label, labelPosition, labelWidth, labelAlign } = callout;
    // Keep the exact path and text anchor while changing the whole callout's emphasis.
    const colour = flash ? flashColour : hovered?.has(point) ? hoverColour : callout.colour;
    context.beginPath();
    context.moveTo(leader[0].x, leader[0].y);
    context.lineTo(leader[1].x, leader[1].y);
    context.lineTo(leader[2].x, leader[2].y);
    context.strokeStyle = '#101820';
    context.lineWidth = flash ? 4 : 3;
    context.stroke();
    context.strokeStyle = colour;
    context.lineWidth = flash ? 2 : 1;
    context.stroke();

    context.fillStyle = colour;
    context.beginPath();
    context.moveTo(arrow[0].x, arrow[0].y);
    context.lineTo(arrow[1].x, arrow[1].y);
    context.lineTo(arrow[2].x, arrow[2].y);
    context.closePath();
    context.fill();
    context.textAlign = labelAlign;
    context.strokeStyle = '#101820';
    context.lineWidth = 2;
    context.strokeText?.(label, labelPosition.x, labelPosition.y, labelWidth);
    context.fillText?.(label, labelPosition.x, labelPosition.y, labelWidth);
  }
  if (omitted) {
    context.textAlign = 'center';
    context.fillStyle = selectedColour;
    context.strokeStyle = '#101820';
    context.lineWidth = 3;
    const message = `${omitted} more designators selected`;
    context.strokeText?.(message, viewport.width / 2, margin);
    context.fillText?.(message, viewport.width / 2, margin);
  }
  context.restore();
}
