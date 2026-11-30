import { boundaryEdges, edgePoint, type GeometryDocument } from '@gerber-studio/geometry';
import styles from './StencilWorkspace.module.css';

// Thumbnails are deliberately bounded presentation samples; manufacturing geometry remains untouched.
export function StencilRecipeThumbnail({ geometry }: { geometry: GeometryDocument }) {
  const b = geometry.boundsMm;
  if (!b) return null;
  const width = Math.max(0.001, b.max.x - b.min.x),
    height = Math.max(0.001, b.max.y - b.min.y);
  const margin = Math.max(width, height) * 0.08;
  const paths = geometry.contours
    .slice(0, 100)
    .map((contour) =>
      boundaryEdges(contour)
        .slice(0, 1000)
        .flatMap((edge) =>
          Array.from({ length: edge.arc ? 24 : 1 }, (_, i) =>
            edgePoint(edge, i / (edge.arc ? 24 : 1)),
          ),
        ),
    )
    .map((points) => `${points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${-p.y}`).join(' ')}Z`)
    .join(' ');
  return (
    <svg
      className={styles.thumbnail}
      viewBox={`${b.min.x - margin} ${-b.max.y - margin} ${width + 2 * margin} ${height + 2 * margin}`}
      aria-hidden="true"
    >
      <path d={paths} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}
