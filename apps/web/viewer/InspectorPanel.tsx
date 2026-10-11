import styles from './InspectorPanel.module.css';
import type { InspectionLayer, InspectPick } from './inspection';
import { sourcesInBounds, sourceText } from './inspection';

function Attributes({ values }: { values: Readonly<Record<string, readonly string[]>> }) {
  return Object.keys(values).length ? (
    <dl>
      {Object.entries(values).map(([name, fields]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{fields.join(', ') || '(empty)'}</dd>
        </div>
      ))}
    </dl>
  ) : (
    <p>Not provided</p>
  );
}
export function InspectorPanel({
  pick,
  hits,
  layers,
  onPick,
  onClear,
}: {
  pick: InspectPick | null;
  hits: readonly InspectPick[];
  layers: readonly InspectionLayer[];
  onPick: (pick: InspectPick) => void;
  onClear: () => void;
}) {
  const sources = pick ? (pick.metadata ? [pick] : sourcesInBounds(pick, layers)) : [];
  const bounds = pick?.geometry.boundsMm;
  const shape = pick?.geometry.shapes[0];
  const circle =
    pick?.geometry.contours.length === 1 && pick.geometry.contours[0]?.kind === 'circle'
      ? pick.geometry.contours[0]
      : null;
  return (
    <aside className={styles.panel} aria-label="Item inspector">
      <h2>Inspect</h2>
      {!pick ? (
        <p>Click artwork to inspect. Repeat a click to cycle overlapping items.</p>
      ) : (
        <>
          <strong>{pick.label}</strong>
          <p>
            {pick.item
              ? 'Resolved artwork'
              : `Source operand · ${pick.operandPolarity ?? pick.metadata?.polarity} exposure · command ${pick.metadata?.polarity}`}
            {pick.layer.geometry?.negativeImage ? ' · Negative image' : ''}
          </p>
          <button type="button" onClick={onClear}>
            Clear inspection
          </button>
          {bounds && (
            <dl>
              <dt>Geometry</dt>
              <dd>{shape?.kind ?? (circle ? 'Circle' : 'Connected contour artwork')}</dd>
              {shape?.kind === 'rectangle' && (
                <>
                  <dt>Rectangle mm</dt>
                  <dd>
                    {shape.width.toFixed(6)} × {shape.height.toFixed(6)}
                  </dd>
                </>
              )}
              {shape?.kind === 'capsule' && (
                <>
                  <dt>Track width mm</dt>
                  <dd>{(2 * shape.radius).toFixed(6)}</dd>
                  <dt>Centreline length mm</dt>
                  <dd>
                    {Math.hypot(shape.end.x - shape.start.x, shape.end.y - shape.start.y).toFixed(
                      6,
                    )}
                  </dd>
                </>
              )}
              {shape?.kind === 'arcStroke' && (
                <>
                  <dt>Track width mm</dt>
                  <dd>{(2 * shape.radius).toFixed(6)}</dd>
                  <dt>Arc radius mm</dt>
                  <dd>{shape.trackRadius.toFixed(6)}</dd>
                  <dt>Arc sweep</dt>
                  <dd>{((shape.sweep * 180) / Math.PI).toFixed(6)}°</dd>
                </>
              )}
              <dt>Size mm</dt>
              <dd>
                {(bounds.max.x - bounds.min.x).toFixed(6)} ×{' '}
                {(bounds.max.y - bounds.min.y).toFixed(6)}
              </dd>
              <dt>Bounds mm</dt>
              <dd>
                {bounds.min.x.toFixed(6)}, {bounds.min.y.toFixed(6)} → {bounds.max.x.toFixed(6)},{' '}
                {bounds.max.y.toFixed(6)}
              </dd>
              {pick.item && (
                <>
                  <dt>Centroid mm</dt>
                  <dd>
                    {pick.item.centre.x.toFixed(6)}, {pick.item.centre.y.toFixed(6)}
                  </dd>
                  <dt>Perimeter mm</dt>
                  <dd>{pick.item.perimeter.toFixed(6)}</dd>
                </>
              )}
              {circle && (
                <>
                  <dt>Diameter mm</dt>
                  <dd>{(circle.radius * 2).toFixed(6)}</dd>
                  <dt>Radius mm</dt>
                  <dd>{circle.radius.toFixed(6)}</dd>
                  <dt>Centre mm</dt>
                  <dd>
                    {circle.centre.x.toFixed(6)}, {circle.centre.y.toFixed(6)}
                  </dd>
                </>
              )}
              <dt>Area mm²</dt>
              <dd>{pick.geometry.areaMm2.toFixed(6)}</dd>
              <dt>Topology</dt>
              <dd>
                {pick.geometry.components} components · {pick.geometry.holes} holes
              </dd>
              <dt>Boundary accuracy</dt>
              <dd>
                {pick.geometry.approximated
                  ? `Approximated ≤ ${pick.geometry.toleranceMm} mm`
                  : 'Exact curves · 0.000001 mm coordinate grid'}
              </dd>
            </dl>
          )}
          {hits.length > 1 && (
            <>
              <h3>Under pointer ({hits.length})</h3>
              <div className={styles.list}>
                {hits.map((hit) => (
                  <button
                    key={hit.key}
                    type="button"
                    aria-pressed={hit.key === pick.key}
                    onClick={() => onPick(hit)}
                  >
                    {hit.label}
                    {hit.item ? ' · artwork' : ' · source'}
                  </button>
                ))}
              </div>
            </>
          )}
          <h3>{pick.metadata ? 'Source' : `Source operations in bounds (${sources.length})`}</h3>
          {!pick.metadata && sources.length > 1 && (
            <p>
              Bounds candidates can include cleared or covered operations. Select a source to
              inspect its operand.
            </p>
          )}
          {!sources.length && (
            <p>
              {pick.layer.geometry?.negativeImage
                ? 'Synthetic image background or no source operand in these bounds.'
                : 'Source provenance unavailable.'}
            </p>
          )}
          <div className={styles.list}>
            {sources.slice(0, 100).map((source) => {
              const metadata = source.metadata;
              if (!metadata) return null;
              const definition = metadata.definition;
              return (
                <details key={source.key} open={sources.length === 1 || !!pick.metadata}>
                  <summary>
                    {metadata.aperture === null ? 'Region' : `D${metadata.aperture}`} ·{' '}
                    {definition?.template ?? 'Definition unavailable'} · line{' '}
                    {metadata.span.startLine} · {metadata.polarity}
                  </summary>
                  {!pick.metadata && (
                    <button type="button" onClick={() => onPick(source)}>
                      Inspect source {source.sourceIndex === null ? '' : source.sourceIndex + 1}
                    </button>
                  )}
                  {definition && (
                    <dl>
                      <dt>Definition</dt>
                      <dd>{definition.raw}</dd>
                      <dt>Parameters ({definition.units})</dt>
                      <dd>{definition.modifiers.join(' × ') || 'None'}</dd>
                    </dl>
                  )}
                  {metadata.transform && (
                    <dl>
                      <dt>Aperture transform</dt>
                      <dd>
                        {metadata.transform.rotation}° · scale {metadata.transform.scale} · mirror{' '}
                        {metadata.transform.mirror}
                      </dd>
                    </dl>
                  )}
                  <h4>Aperture attributes</h4>
                  <Attributes values={metadata.apertureAttributes} />
                  <h4>Object attributes</h4>
                  <Attributes values={metadata.objectAttributes} />
                  {metadata.contained && (
                    <details>
                      <summary>Contained block commands ({metadata.contained.length})</summary>
                      {metadata.contained.map((contained) => (
                        <p key={`${contained.span.startOffset}-${contained.aperture}`}>
                          Line {contained.span.startLine} ·{' '}
                          {contained.aperture === null ? 'Region' : `D${contained.aperture}`} ·{' '}
                          {contained.polarity}
                        </p>
                      ))}
                    </details>
                  )}
                  <details>
                    <summary>Gerber source · line {metadata.span.startLine}</summary>
                    <pre>{sourceText(source)}</pre>
                  </details>
                </details>
              );
            })}
          </div>
          {sources.length > 100 && (
            <p>
              Showing 100 of {sources.length} bounds candidates. Pick a source directly on the
              canvas.
            </p>
          )}
        </>
      )}
      {layers.some((layer) => layer.error) && (
        <p role="alert">
          {layers
            .filter((layer) => layer.error)
            .map((layer) => `${layer.layer.displayName}: ${layer.error}`)
            .join(' · ')}
        </p>
      )}
    </aside>
  );
}
