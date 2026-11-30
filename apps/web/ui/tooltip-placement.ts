export const tooltipHoverDelay = 700;

type Rectangle = { left: number; top: number; right: number; bottom: number };
export type TooltipPoint = { x: number; y: number };
type Size = { width: number; height: number };

function overlap(a: Rectangle, b: Rectangle) {
  return (
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
  );
}

// Bounds share one CSS-pixel coordinate space. A hover tip stays within one gap of the
// pointer. Keyboard tips use the control group as an exclusion because there is no pointer anchor.
export function placeTooltip(
  anchor: Rectangle,
  group: Rectangle,
  { width, height }: Size,
  viewport: Rectangle,
  occupied: readonly Rectangle[] = [],
  pointer?: TooltipPoint,
) {
  const edge = 8;
  const gap = pointer ? 12 : 8;
  const left = viewport.left + edge;
  const right = viewport.right - edge;
  const top = viewport.top + edge;
  const bottom = viewport.bottom - edge;
  const x = pointer?.x ?? (anchor.left + anchor.right) / 2;
  const y = pointer?.y ?? (anchor.top + anchor.bottom) / 2;
  const centreX = Math.max(left, Math.min(x - width / 2, right - width));
  const centreY = Math.max(top, Math.min(y - height / 2, bottom - height));
  const candidates = [
    { x: centreX, y: (pointer?.y ?? group.top) - height - gap },
    { x: centreX, y: (pointer?.y ?? group.bottom) + gap },
    { x: (pointer?.x ?? group.right) + gap, y: centreY },
    { x: (pointer?.x ?? group.left) - width - gap, y: centreY },
  ];

  let best: (typeof candidates)[number] | null = null;
  let leastAnchorOverlap = Infinity;
  let leastOverlap = Infinity;
  for (const candidate of candidates) {
    const { x, y } = candidate;
    if (x < left || y < top || x + width > right || y + height > bottom) continue;
    const bounds = { left: x, top: y, right: x + width, bottom: y + height };
    // Prefer keeping the trigger itself clear, then minimise overlap with nearby UI.
    const anchorOverlap = pointer ? overlap(bounds, anchor) : 0;
    const area =
      occupied.reduce((sum, item) => sum + overlap(bounds, item), 0) +
      (pointer ? overlap(bounds, group) : 0);
    if (
      anchorOverlap < leastAnchorOverlap ||
      (anchorOverlap === leastAnchorOverlap && area < leastOverlap)
    ) {
      best = candidate;
      leastAnchorOverlap = anchorOverlap;
      leastOverlap = area;
    }
  }
  return best;
}
