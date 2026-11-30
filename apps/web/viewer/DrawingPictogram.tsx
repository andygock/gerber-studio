import type { DrawingKind } from './drawing-input';

type Symbol = DrawingKind | 'rect-array' | 'polar-array' | 'ortho';
// Native SVG pictograms are presentation only. The owning button supplies its accessible name and tooltip.
export function DrawingPictogram({ kind }: { kind: Symbol }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="square"
      strokeLinejoin="miter"
    >
      {kind === 'line' && (
        <>
          <path d="M3 15L17 5" />
          <rect x="2" y="14" width="2" height="2" fill="currentColor" />
          <rect x="16" y="4" width="2" height="2" fill="currentColor" />
        </>
      )}
      {kind === 'polyline' && (
        <>
          <path d="M3 15L7 5L13 13L17 4" />
          <rect x="2" y="14" width="2" height="2" fill="currentColor" />
          <rect x="6" y="4" width="2" height="2" fill="currentColor" />
          <rect x="12" y="12" width="2" height="2" fill="currentColor" />
          <rect x="16" y="3" width="2" height="2" fill="currentColor" />
        </>
      )}
      {kind === 'rectangle' && <rect x="3" y="4" width="14" height="12" />}
      {kind === 'circle' && (
        <>
          <circle cx="10" cy="10" r="7" />
          <path d="M8 10H12M10 8V12" />
        </>
      )}
      {kind === 'polygon' && <path d="M6 3H14L18 10L14 17H6L2 10Z" />}
      {kind === 'rect-array' &&
        [4, 12].flatMap((y) =>
          [2, 8, 14].map((x) => <rect key={`${x},${y}`} x={x} y={y} width="4" height="4" />),
        )}
      {kind === 'polar-array' && (
        <>
          <circle cx="10" cy="10" r="6" strokeDasharray="1 2" />
          {[
            [8, 1],
            [15, 8],
            [8, 15],
            [1, 8],
          ].map(([x, y]) => (
            <rect
              key={`${x},${y}`}
              x={x}
              y={y}
              width="4"
              height="4"
              fill="var(--colour-background)"
            />
          ))}
          <path d="M9 10H11M10 9V11" />
        </>
      )}
      {kind === 'ortho' && (
        <>
          <path d="M4 3V16H17" />
          <path d="M4 11H9V16" />
        </>
      )}
    </svg>
  );
}
