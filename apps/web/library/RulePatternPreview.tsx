import { type GeometryDocument, unionBounds } from '@gerber-studio/geometry';
import { drawGeometry, strokeGeometry } from '@gerber-studio/renderer';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { geometryCentre } from '../artwork/replacement';
import { fitCamera, type Viewport } from '../viewer/camera';
import styles from './LibraryPanel.module.css';
import type { LibraryRevision, LibraryRule } from './model';

const dimension = new Intl.NumberFormat('en-AU', { maximumSignificantDigits: 5 });

function patternSize({ boundsMm, components }: GeometryDocument) {
  if (!boundsMm) return 'No openings';
  const width = dimension.format(boundsMm.max.x - boundsMm.min.x);
  const height = dimension.format(boundsMm.max.y - boundsMm.min.y);
  return `${width} × ${height} mm · ${components} ${components === 1 ? 'opening' : 'openings'}`;
}

export function RulePatternPreview({
  rule,
  replacement,
}: {
  rule: LibraryRule;
  replacement: LibraryRevision;
}) {
  const id = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [showSource, setShowSource] = useState(true);
  const [showReplacement, setShowReplacement] = useState(true);
  const source = rule.source;

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    // Every rule has a preview, but only visible rows need a measured, device-scale canvas.
    let resize: ResizeObserver | undefined;
    const intersection = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        if (resize) return;
        resize = new ResizeObserver(([size]) => {
          if (!size) return;
          const { width, height } = size.contentRect;
          if (width > 0 && height > 0) setViewport({ width, height });
        });
        resize.observe(element);
      } else {
        resize?.disconnect();
        resize = undefined;
        setViewport(null);
      }
    });
    intersection.observe(element);
    return () => {
      intersection.disconnect();
      resize?.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    if (!viewport || (!showSource && !showReplacement)) {
      // Shrinking releases the full-size backing store without changing the row's CSS dimensions.
      element.width = 1;
      element.height = 1;
      return;
    }
    const context = element.getContext('2d');
    if (!context) return;
    const { width, height } = viewport;
    const { geometry, anchor } = replacement;
    const centre = geometryCentre(source);
    // Geometry rules place the saved anchor at the source bounds centre. For D-code rules
    // the archive stores a sample flash's material without its original flash origin.
    const alignedPoint = rule.dcode ? geometryCentre(geometry) : anchor;
    const dx = centre.x - alignedPoint.x;
    const dy = centre.y - alignedPoint.y;
    const bounds = geometry.boundsMm;
    // Fit both patterns even when one is hidden, so visibility toggles never change position or scale.
    const camera = fitCamera(
      unionBounds([
        source.boundsMm,
        bounds && {
          min: { x: bounds.min.x + dx, y: bounds.min.y + dy },
          max: { x: bounds.max.x + dx, y: bounds.max.y + dy },
        },
      ]),
      viewport,
    );
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.max(1, Math.round(width * ratio));
    element.height = Math.max(1, Math.round(height * ratio));
    // Account for backing-pixel rounding independently on each axis to keep one CSS-pixel scale.
    const ratioX = element.width / width;
    const ratioY = element.height / height;
    const scale = camera.pixelsPerMm;
    const x = width / 2 - camera.centre.x * scale;
    const y = height / 2 + camera.centre.y * scale;
    const colours = getComputedStyle(element);
    context.lineWidth = 1.5 / scale;
    if (showReplacement) {
      context.setTransform(
        ratioX * scale,
        0,
        0,
        -ratioY * scale,
        ratioX * (x + dx * scale),
        ratioY * (y - dy * scale),
      );
      context.globalAlpha = 0.25;
      const colour = colours.getPropertyValue('--rule-replacement').trim();
      drawGeometry(context, geometry, colour);
      context.globalAlpha = 1;
      strokeGeometry(context, geometry, colour);
    }
    if (showSource) {
      // A dashed outline remains distinguishable when both patterns have identical boundaries.
      context.setTransform(ratioX * scale, 0, 0, -ratioY * scale, ratioX * x, ratioY * y);
      context.setLineDash([5 / scale, 4 / scale]);
      strokeGeometry(context, source, colours.getPropertyValue('--rule-source').trim());
    }
  }, [replacement, rule.dcode, showReplacement, showSource, source, viewport]);

  return (
    <section className={styles.rulePreview} aria-label={`Pattern comparison for ${rule.name}`}>
      <div className={styles.rulePreviewControls}>
        <label className={styles.ruleSource}>
          <input
            type="checkbox"
            aria-labelledby={`${id}-source`}
            aria-describedby={`${id}-source-size`}
            checked={showSource}
            onChange={(e) => setShowSource(e.target.checked)}
          />
          <span className={styles.ruleSwatch} aria-hidden="true" />
          <span id={`${id}-source`}>{rule.dcode ? 'Source flash' : 'Source pattern'}</span>
          <span className={styles.ruleSize} id={`${id}-source-size`}>
            {patternSize(source)}
          </span>
        </label>
        <label className={styles.ruleReplacement}>
          <input
            type="checkbox"
            aria-labelledby={`${id}-replacement`}
            aria-describedby={`${id}-replacement-size`}
            checked={showReplacement}
            onChange={(e) => setShowReplacement(e.target.checked)}
          />
          <span className={styles.ruleSwatch} aria-hidden="true" />
          <span id={`${id}-replacement`}>Replacement pattern</span>
          <span className={styles.ruleSize} id={`${id}-replacement-size`}>
            {patternSize(replacement.geometry)}
          </span>
        </label>
      </div>
      <div className={styles.rulePreviewFrame}>
        <canvas
          ref={canvas}
          className={styles.previewCanvas}
          role="img"
          aria-label="Source and replacement pattern comparison"
        />
        {!showSource && !showReplacement && <p role="status">Turn on a pattern to view it.</p>}
      </div>
      <p className={styles.dimensions}>
        {rule.dcode
          ? 'Centred comparison of the saved flash. Review placement and inherited transforms on the target layer.'
          : 'Replacement anchor aligned to the source bounds centre at 0°. Both patterns share one scale.'}
      </p>
    </section>
  );
}
