import styles from './InspectorPanel.module.css';
import type { InspectionLayer, InspectPick } from './inspection';
import {
  apertureDescription,
  type RelatedCriterion,
  relatedValue,
  sourceContext,
  sourcesInBounds,
  sourceText,
} from './inspection';
import { arcDetails } from './measurements';
import { PanelSection } from './PanelGroup';

// Attribute names/fields remain supplied source metadata; React renders them as text rather than markup.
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
  related,
  onRelated,
  onClearRelated,
}: {
  pick: InspectPick | null;
  hits: readonly InspectPick[];
  layers: readonly InspectionLayer[];
  onPick: (pick: InspectPick) => void;
  onClear: () => void;
  related: { criterion: RelatedCriterion; picks: readonly InspectPick[] } | null;
  onRelated: (pick: InspectPick, criterion: RelatedCriterion) => void;
  onClearRelated: () => void;
}) {
  // Bounds hits are provenance candidates, not a claim that every operand contributed to the final material.
  const sources = pick ? (pick.metadata ? [pick] : sourcesInBounds(pick, layers)) : [];
  const bounds = pick?.geometry.boundsMm;
  const shape = pick?.geometry.shapes[0];
  const arcs = pick ? arcDetails(pick.geometry) : [];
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
          {related && (
            <section aria-label="Related source operands">
              <h3>
                Related {related.criterion === 'dcode' ? 'D-code' : related.criterion} (
                {related.picks.length})
              </h3>
              <p>Source operands · cyan dashed outlines · includes clear or covered operations</p>
              <button type="button" onClick={onClearRelated}>
                Clear related highlights
              </button>
              <div className={styles.list}>
                {related.picks.slice(0, 100).map((source) => (
                  <button key={source.key} type="button" onClick={() => onPick(source)}>
                    {source.label}
                  </button>
                ))}
              </div>
              {related.picks.length > 100 && (
                <p>Showing 100 of {related.picks.length} operands; all are highlighted.</p>
              )}
            </section>
          )}
          {bounds && (
            <>
              <dl className={styles.quick}>
                <dt>Size mm</dt>
                <dd>
                  {(bounds.max.x - bounds.min.x).toFixed(6)} ×{' '}
                  {(bounds.max.y - bounds.min.y).toFixed(6)}
                </dd>
                {pick.item && (
                  <>
                    <dt>Centroid mm</dt>
                    <dd>
                      {pick.item.centre.x.toFixed(6)}, {pick.item.centre.y.toFixed(6)}
                    </dd>
                  </>
                )}
              </dl>
              <PanelSection title={<>Geometry details</>}>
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
                        {Math.hypot(
                          shape.end.x - shape.start.x,
                          shape.end.y - shape.start.y,
                        ).toFixed(6)}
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
                    {bounds.min.x.toFixed(6)}, {bounds.min.y.toFixed(6)} → {bounds.max.x.toFixed(6)}
                    , {bounds.max.y.toFixed(6)}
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
              </PanelSection>
            </>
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
          {arcs.length > 0 && (
            <PanelSection title={<>Boundary arcs ({arcs.length})</>}>
              {arcs.slice(0, 100).map((arc) => (
                <p key={`${arc.point.x}-${arc.point.y}-${arc.radius}-${arc.sweep}`}>
                  Radius {arc.radius.toFixed(6)} mm · sweep {arc.sweep.toFixed(3)}°
                </p>
              ))}
              {arcs.length > 100 && <p>Showing 100 arcs.</p>}
            </PanelSection>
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
                <PanelSection
                  key={source.key}
                  defaultOpen={sources.length === 1 || !!pick.metadata}
                  title={
                    <>
                      {metadata.aperture === null ? 'Region' : `D${metadata.aperture}`} ·{' '}
                      {definition?.template ?? 'Definition unavailable'} · line{' '}
                      {metadata.span.startLine} · {metadata.polarity}
                    </>
                  }
                >
                  <p>{apertureDescription(metadata)}</p>
                  <div className={styles.actions}>
                    {(['dcode', 'net', 'component'] as const).map((criterion) => (
                      <button
                        key={criterion}
                        type="button"
                        disabled={relatedValue(source, criterion) === null}
                        onClick={() => onRelated(source, criterion)}
                      >
                        Same {criterion === 'dcode' ? 'D-code' : criterion}
                      </button>
                    ))}
                  </div>
                  {!pick.metadata && (
                    <button type="button" onClick={() => onPick(source)}>
                      Inspect source {source.sourceIndex === null ? '' : source.sourceIndex + 1}
                    </button>
                  )}
                  {definition && (
                    <PanelSection title={<>Aperture definition</>}>
                      <dl>
                        <dt>Definition</dt>
                        <dd>{definition.raw}</dd>
                        <dt>Source units</dt>
                        <dd>{definition.units}</dd>
                        <dt>Parameters</dt>
                        <dd>{definition.modifiers.join(' × ') || 'None'}</dd>
                      </dl>
                    </PanelSection>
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
                  <PanelSection
                    defaultOpen={
                      Object.keys(metadata.apertureAttributes).length > 0 ||
                      Object.keys(metadata.objectAttributes).length > 0
                    }
                    title={
                      <>
                        Attributes
                        {Object.keys(metadata.apertureAttributes).length ||
                        Object.keys(metadata.objectAttributes).length
                          ? ''
                          : ' · not provided'}
                      </>
                    }
                  >
                    <h4>Aperture attributes</h4>
                    <Attributes values={metadata.apertureAttributes} />
                    <h4>Object attributes</h4>
                    <Attributes values={metadata.objectAttributes} />
                  </PanelSection>
                  {metadata.contained && (
                    <PanelSection
                      title={<>Contained block commands ({metadata.contained.length})</>}
                    >
                      {metadata.contained.map((contained) => (
                        <p key={`${contained.span.startOffset}-${contained.aperture}`}>
                          Line {contained.span.startLine} ·{' '}
                          {contained.aperture === null ? 'Region' : `D${contained.aperture}`} ·{' '}
                          {contained.polarity}
                        </p>
                      ))}
                    </PanelSection>
                  )}
                  <PanelSection title={<>Gerber source · line {metadata.span.startLine}</>}>
                    <pre>{sourceText(source)}</pre>
                    <pre>{sourceContext(source)}</pre>
                  </PanelSection>
                </PanelSection>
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
