// Coordinates are drawing pixels. Short dimensions use arrows on the outside of the measured span.
// Use separate witness origins when the two measured faces end at different heights or widths.
export function StencilDrawingDimension({
  axis,
  start,
  end,
  from,
  endFrom = from,
  rail,
  arrow,
}: {
  axis: 'x' | 'y';
  start: number;
  end: number;
  from: number;
  endFrom?: number;
  rail: number;
  arrow: string;
}) {
  const line = (a: number, b: number, c: number, d: number, head = false, tail = false) => (
    <line
      x1={axis === 'x' ? a : b}
      y1={axis === 'x' ? b : a}
      x2={axis === 'x' ? c : d}
      y2={axis === 'x' ? d : c}
      markerStart={tail ? arrow : undefined}
      markerEnd={head ? arrow : undefined}
    />
  );
  return (
    <g>
      {line(start, from, start, rail)}
      {end !== start && line(end, endFrom, end, rail)}
      {end - start >= 12 ? (
        line(start, rail, end, rail, true, true)
      ) : (
        <>
          {line(start - 10, rail, start, rail, true)}
          {end > start && line(end, rail, start, rail)}
          {line(end + 10, rail, end, rail, true)}
        </>
      )}
    </g>
  );
}
