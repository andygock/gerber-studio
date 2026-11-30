import type { GeometryDocument } from '@gerber-studio/geometry';
import type { ArtworkReplacement, BoardLayer } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReplacementOverlay } from '../artwork/ReplacementPanel';
import { replacementInWorker } from '../artwork/replacement-worker';
import { defaultProfileSnapshot } from '../artwork/stencil-analysis';
import type { StencilFinding } from '../artwork/stencil-checks';
import type {
  StencilModification,
  StencilModificationPreview,
} from '../artwork/stencil-modifications';
import { stencilOperands } from '../artwork/stencil-modifications';
import {
  type AssignmentRow,
  attributeAssignments,
  type StencilRule,
  type StencilSetup,
} from '../artwork/stencil-rules';
import type { ArtworkEditing } from '../artwork/types';
import { SaveReplacementShape } from '../library/SaveReplacementShape';
import styles from './StencilAnalysisPanel.module.css';
import { StencilDockPanel } from './StencilDockPanel';
import { StencilReportPanel } from './StencilReportPanel';
import workspace from './StencilWorkspace.module.css';
import { oneOf, useSessionSetting } from './session-setting';
import type { PatternSelection } from './usePatternSelection';

// Parameter drafts stay separate from the immutable accepted operation. Changes invalidate the dry-run;
// application uses the ordinary history/stale-owner transaction rather than publishing targets one by one.
export function StencilRulesPanel({
  layer,
  mode,
  template,
  targets,
  selection,
  selectedGroups,
  editing,
  onOverlay,
  onFit,
  operationRequest,
  active = false,
  footerHost,
}: {
  active?: boolean | undefined;
  footerHost?: HTMLElement | null | undefined;
  operationRequest?: { operationId: string; nonce: string } | null | undefined;
  layer: BoardLayer<GeometryDocument>;
  mode: 'flashes' | 'resolved';
  template: StencilModification;
  targets: readonly string[];
  selection: PatternSelection | undefined;
  selectedGroups?: readonly (readonly string[])[] | undefined;
  editing: ArtworkEditing | undefined;
  onOverlay: (value: ReplacementOverlay | null) => void;
  onFit: ((geometry: GeometryDocument, findings?: readonly StencilFinding[]) => void) | undefined;
}) {
  const owner = layer.geometry,
    base = mode === 'flashes' ? (layer.artworkReplacementBase ?? owner) : owner;
  const [setup, setSetup] = useState<StencilSetup>({
      version: 1,
      mode,
      assignments: [],
      rules: [],
    }),
    [adjust, setAdjust] = useState<ArtworkReplacement<GeometryDocument> | null>(null);
  const input = adjust?.inputGeometry ?? base;
  const [savedNotes, setSavedNotes] = useState<StencilModification['manufacturing']>();
  // Adjustments retain their own saved notes; a different live template cannot overwrite them.
  const manufacturing = adjust ? savedNotes : template.manufacturing;
  const [automatic, rememberAutomatic, setAutomatic] = useSessionSetting(
    'stencil.rules.automatic',
    true,
    (value) => typeof value === 'boolean',
  );
  const [filter, setFilter] = useState('');
  const dryRun = useRef<() => void>(() => {});
  const [manualTargets, setManualTargets] = useState('');
  // Live target IDs belong to base; older resolved snapshots require explicitly entered original IDs.
  const reviewedTargets = new Set(targets);
  const groupChoices =
    !adjust && mode === 'resolved'
      ? selectedGroups?.filter(
          (group) => group.length > 1 && group.every((id) => reviewedTargets.has(id)),
        )
      : undefined;
  const groupTargets = manualTargets.trim()
    ? manualTargets
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : input === base
      ? targets
      : [];
  const [component, setComponent] = useState(''),
    [family, setFamily] = useState(''),
    [axis, setAxis] = useState(0),
    [direction, setDirection] = useState(0),
    [reviewed, setReviewed] = useState(false);
  const [kind, setKind] = useSessionSetting<StencilRule['kind']>(
      'stencil.rules.kind',
      'package',
      oneOf('occurrence', 'component', 'package', 'definition', 'geometry'),
    ),
    [value, setValue] = useState(''),
    [name, setName] = useState('Rule');
  const [assignmentReport, setAssignmentReport] = useState<
    import('../artwork/stencil-report').PortableStencilReport | null
  >(null);
  const reportOwner = useRef(owner);
  const [rows, setRows] = useState<readonly AssignmentRow[]>([]),
    [accepted, setAccepted] = useState<readonly string[]>([]),
    [preview, setPreview] = useState<StencilModificationPreview | null>(null),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false),
    [ack, setAck] = useState(false),
    [page, setPage] = useState(0);
  const controller = useRef<AbortController | null>(null),
    draftOwner = useRef(input);
  const loadBatch = (op: ArtworkReplacement<GeometryDocument>) => {
    const batch = JSON.parse(op.recipe).stencilBatch;
    draftOwner.current = op.inputGeometry;
    setAssignmentReport(null);
    setSavedNotes(batch.manufacturing);
    setAdjust(op);
    setSetup(batch.setup);
    setAccepted(batch.accepted);
    // Restoring IDs is cheap; bounded cancellable dry-run performs geometry admission off-thread.
    setRows([]);
    setStatus(
      'Saved batch loaded. Dry-run assignments before preview; previously excluded targets stay excluded.',
    );
  };
  // A stack action restores the saved accepted subset and still requires a fresh cancellable dry-run.
  // biome-ignore lint/correctness/useExhaustiveDependencies: requests are explicit nonce-scoped user actions.
  useEffect(() => {
    const op = layer.artworkReplacements?.find((op) => op.id === operationRequest?.operationId);
    if (op && JSON.parse(op.recipe).stencilBatch) loadBatch(op);
  }, [operationRequest]);
  const key = JSON.stringify([setup, accepted, adjust?.id, manufacturing]);
  // An owner change cancels work; old IDs may only be reused through an explicit saved-batch adjustment.
  // biome-ignore lint/correctness/useExhaustiveDependencies: key and owner describe the complete preview contract.
  useEffect(() => {
    controller.current?.abort();
    setBusy(false);
    setPreview(null);
    setAck(false);
    onOverlay(null);
    return () => {
      controller.current?.abort();
      onOverlay(null);
    };
  }, [key, owner, onOverlay]);
  const stale = draftOwner.current !== input || setup.mode !== mode;
  const changed = (next: StencilSetup) => {
    setSetup(next);
    setAssignmentReport(null);
    setRows([]);
    setAccepted([]);
    setPage(0);
  };
  const blocked = !owner || !input || editing?.disabled || !editing?.onReplacement || busy || stale;
  dryRun.current = () => {
    if (blocked) return;

    if (!input || !owner) return;
    const task = new AbortController();
    controller.current?.abort();
    controller.current = task;
    setBusy(true);
    setRows([]);
    setAssignmentReport(null);
    void replacementInWorker(
      {
        kind: 'stencilAssignments',
        current: owner,
        input,
        setup,
        reportContext: {
          source: layer.sourceName,
          layerId: layer.id,
          layerName: layer.displayName,
        },
      },
      task.signal,
    )
      .then((result) => {
        if (task.signal.aborted) return;
        setRows(result.assignmentRows);
        setAccepted(
          result.assignmentRows
            .filter((r) => r.status === 'ready' && (!adjust || accepted.includes(r.target)))
            .map((r) => r.target),
        );
        reportOwner.current = owner;
        setAssignmentReport(result.report);
        setStatus(
          `${result.assignmentRows.length} targets reviewed; ${result.assignmentRows.filter((r) => r.status !== 'ready').length} conflicts/unassigned/ineligible remain.`,
        );
      })
      .catch((error) => {
        if (!task.signal.aborted) setStatus(String(error));
      })
      .finally(() => {
        if (controller.current === task) setBusy(false);
      });
  };
  const setupKey = JSON.stringify(setup);
  // Configuration owns review work; accepting individual rows does not restart the dry-run.
  // biome-ignore lint/correctness/useExhaustiveDependencies: serialised setup and immutable owners are the request contract.
  useEffect(() => {
    if (!active || !automatic || !setup.rules.length || stale) return;
    const timer = setTimeout(() => dryRun.current(), 350);
    return () => {
      clearTimeout(timer);
      controller.current?.abort();
    };
  }, [setupKey, owner, input, active, automatic]);
  const filteredRows = rows.filter((r) =>
    `${r.target} ${r.component} ${r.family} ${r.status} ${r.note}`
      .toLocaleLowerCase()
      .includes(filter.toLocaleLowerCase()),
  );
  const actions = (
    <div className={workspace.footer}>
      <p role="status">{status || `${accepted.length} accepted targets`}</p>
      <button
        type="button"
        disabled={blocked || !accepted.length || !rows.length}
        onClick={() => {
          if (!owner || !input) return;
          const task = new AbortController();
          controller.current?.abort();
          controller.current = task;
          setBusy(true);
          setPreview(null);
          setAck(false);
          void replacementInWorker(
            {
              kind: 'stencilBatch',
              reportContext: {
                source: layer.sourceName,
                layerId: layer.id,
                layerName: layer.displayName,
              },
              current: owner,
              input,
              baseline: layer.artworkReplacementBase ?? owner,
              operations: layer.artworkReplacements ?? [],
              batch: {
                version: 1,
                setup,
                accepted,
                ...(manufacturing ? { manufacturing } : {}),
              },
              adjustId: adjust?.id ?? null,
            },
            task.signal,
          )
            .then((result) => {
              if (task.signal.aborted) return;
              setPreview(result);
              onOverlay({ layerId: layer.id, owner, preview: result, view: 'result' });
              setStatus(
                `Batch preview: ${owner.areaMm2.toFixed(4)} → ${result.geometry.areaMm2.toFixed(4)} mm². ${result.warnings.join(' ')}`,
              );
            })
            .catch((error) => {
              if (!task.signal.aborted) setStatus(String(error));
            })
            .finally(() => {
              if (controller.current === task) setBusy(false);
            });
        }}
      >
        Preview accepted rule batch
      </button>
      {busy && (
        <button
          type="button"
          onClick={() => {
            controller.current?.abort();
            setBusy(false);
            setAutomatic(false);
          }}
        >
          Cancel rule work
        </button>
      )}
      {preview && !stale && (
        <>
          <label>
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />I
            reviewed the accepted set, missing assignments, geometry and warnings
          </label>
          <button
            type="button"
            disabled={!ack || busy || editing?.disabled}
            onClick={() => {
              if (!owner || !editing?.onReplacement) return;
              const op = { ...preview.operation, id: adjust?.id ?? crypto.randomUUID() };
              setBusy(true);
              void editing
                .onReplacement(layer.id, owner, op, adjust?.id)
                .then((ok) => {
                  if (ok) {
                    setPreview(null);
                    onOverlay(null);
                    setStatus('Accepted rule batch applied as one undoable operation.');
                  }
                })
                .catch((error) => setStatus(String(error)))
                .finally(() => setBusy(false));
            }}
          >
            Apply accepted rule batch
          </button>
          <SaveReplacementShape
            name={preview.operation.name}
            target={preview.inserted}
            source={preview.removalMask}
            matchingTolerance={selection?.tolerance}
            disabled={busy || !!editing?.disabled}
          />
        </>
      )}
    </div>
  );
  return (
    <section aria-label="Component/package rules and batch review">
      <h4>Component/package rules</h4>
      <label>
        <input
          type="checkbox"
          checked={automatic}
          onChange={(e) => rememberAutomatic(e.target.checked)}
        />
        Automatic assignment review
      </label>
      <p>
        Rules: occurrence → component → package → definition/geometry. Equal-priority ties and
        overlapping assignments are conflicts. Missing component metadata remains unavailable.
      </p>
      {stale && (
        <p>Target snapshot/mode changed. Start a new rule setup or adjust a saved batch.</p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          draftOwner.current = base;
          setAdjust(null);
          changed({ version: 1, mode, assignments: [], rules: [] });
        }}
      >
        Start new rule setup
      </button>
      <p>
        Reviewed targets: {targets.join(', ') || 'none'}. Select/review targets in the modification
        controls above.
      </p>
      {!!groupChoices?.length && (
        <label>
          Selected pad group
          <select
            value=""
            onChange={(event) => {
              const group = groupChoices[Number(event.target.value)];
              if (!group) return;
              // Import membership into the existing explicit review, with its own orientation.
              setManualTargets(group.join(', '));
              setReviewed(false);
            }}
          >
            <option value="" disabled>
              Choose group…
            </option>
            {groupChoices.map((group, index) => (
              <option key={group.join(',')} value={index}>
                Group {index + 1} · {group.length} pads
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Explicit group target IDs (comma-separated; required for older resolved snapshots)
        <input
          aria-label="Assignment target IDs"
          value={manualTargets}
          maxLength={5000}
          onChange={(e) => {
            setManualTargets(e.target.value);
            setReviewed(false);
          }}
        />
      </label>
      <label>
        Component identity
        <input
          aria-label="Assignment component"
          value={component}
          maxLength={160}
          onChange={(e) => setComponent(e.target.value)}
        />
      </label>
      <label>
        Package family
        <input
          aria-label="Assignment package family"
          value={family}
          maxLength={160}
          onChange={(e) => setFamily(e.target.value)}
        />
      </label>
      <label>
        Body/pair axis (world °)
        <input
          aria-label="Assignment axis"
          type="number"
          value={axis}
          onChange={(e) => setAxis(Number(e.target.value))}
        />
      </label>
      <label>
        Facing +X (world °)
        <input
          aria-label="Assignment direction"
          type="number"
          value={direction}
          onChange={(e) => setDirection(Number(e.target.value))}
        />
      </label>
      <label>
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
        I reviewed target grouping, identity and orientation
      </label>
      <button
        type="button"
        disabled={blocked || !reviewed || !groupTargets.length}
        onClick={() =>
          changed({
            ...setup,
            assignments: [
              ...setup.assignments,
              {
                id: crypto.randomUUID(),
                targets: [...groupTargets],
                component,
                family,
                axisDegrees: axis,
                worldDegrees: direction,
                reviewed: true,
                evidence: 'Manual target grouping and world orientation review',
              },
            ],
          })
        }
      >
        Assign reviewed target group
      </button>
      <button
        type="button"
        disabled={blocked || mode !== 'flashes' || !reviewed}
        onClick={() => {
          if (input) {
            const candidates = attributeAssignments(input);
            changed({
              ...setup,
              assignments: [
                ...setup.assignments,
                ...candidates.map((a) => ({
                  ...a,
                  family,
                  axisDegrees: axis,
                  worldDegrees: direction,
                })),
              ],
            });
            setStatus(
              `${candidates.length} supplied component attribute groups accepted with the reviewed orientation. No package inferred.`,
            );
          }
        }}
      >
        Use supplied component attributes
      </button>
      {setup.assignments.map((a) => (
        <p key={a.id}>
          {a.component || 'Unlabelled'} / {a.family || 'no package'}: {a.targets.join(', ')}; axis{' '}
          {a.axisDegrees}°, facing {a.worldDegrees}°. {a.evidence}{' '}
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              changed({ ...setup, assignments: setup.assignments.filter((v) => v.id !== a.id) })
            }
          >
            Remove assignment {a.component || a.id}
          </button>
        </p>
      ))}
      <label>
        Rule scope
        <select
          aria-label="Stencil rule scope"
          value={kind}
          onChange={(e) => setKind(e.target.value as StencilRule['kind'])}
        >
          {['occurrence', 'component', 'package', 'definition', 'geometry'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        Exact scope value
        <input
          aria-label="Stencil rule value"
          value={value}
          maxLength={160}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <label>
        Rule name
        <input
          aria-label="Stencil rule name"
          value={name}
          maxLength={160}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <p>
        Occurrence uses its reviewed target ID; definition uses the exact layer key shown above.
        Geometry rules copy only a complete existing boundary search in resolved mode; ambiguity
        requires the explicit orientation/group review.
      </p>
      <button
        type="button"
        disabled={
          blocked ||
          !name.trim() ||
          (kind !== 'geometry' && !value.trim()) ||
          (kind === 'geometry' &&
            (mode !== 'resolved' ||
              input !== owner ||
              selection?.result?.status !== 'complete' ||
              !reviewed))
        }
        onClick={() => {
          const candidates =
            selection?.result?.status === 'complete'
              ? selection.result.matches.flatMap((m) => m.itemIds)
              : [];
          changed({
            ...setup,
            rules: [
              ...setup.rules,
              {
                id: crypto.randomUUID(),
                revision: 1,
                kind,
                value,
                name,
                template: structuredClone({
                  version: 1,
                  edit: template.edit,
                  frame: template.frame ?? { axes: 'world', angleDegrees: 0 },
                  profile: template.profile ?? defaultProfileSnapshot,
                  customer: '',
                  family,
                }),
                ...(kind === 'geometry'
                  ? {
                      candidates: [...new Set(candidates)],
                      evidence: `Complete boundary search; tolerance ${selection?.tolerance} mm; ${selection?.result?.matches.length} candidates; ${selection?.result?.uncertain ?? 0} unverified candidates excluded; manual ambiguity review`,
                    }
                  : {}),
              },
            ],
          });
        }}
      >
        Add rule using current recipe parameters
      </button>
      {setup.rules.map((r) => (
        <p key={r.id}>
          {r.name} v{r.revision}: {r.kind} {r.value}; {r.template.edit.kind}. {r.evidence}
          <button
            type="button"
            disabled={busy}
            onClick={() => changed({ ...setup, rules: setup.rules.filter((v) => v.id !== r.id) })}
          >
            Remove rule {r.name}
          </button>
        </p>
      ))}
      <button type="button" disabled={blocked} onClick={() => dryRun.current()}>
        Dry-run rule assignments
      </button>
      {!!rows.length && !stale && (
        <>
          <p>
            Accepted {accepted.length}/{rows.length}. Conflicted, unassigned and ineligible targets
            are excluded.
          </p>
          <StencilDockPanel title="Batch assignments">
            <label>
              Filter assignments
              <input
                aria-label="Filter batch assignments"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              />
            </label>
            <div className={styles.scroll}>
              <table>
                <thead>
                  <tr>
                    <th>Accept</th>
                    <th>Target</th>
                    <th>Component/package</th>
                    <th>Status / rule / overrides</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.slice(page * 20, page * 20 + 20).map((r) => (
                    <tr key={r.target}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Accept batch ${r.target}`}
                          disabled={busy || r.status !== 'ready'}
                          checked={accepted.includes(r.target)}
                          onChange={(e) =>
                            setAccepted(
                              e.target.checked
                                ? [...accepted, r.target]
                                : accepted.filter((id) => id !== r.target),
                            )
                          }
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => {
                            const row = preview?.targetRows?.find((t) => t.id === r.target);
                            const geometry =
                              row?.output ??
                              (input
                                ? stencilOperands(input, {
                                    version: 1,
                                    mode,
                                    targets: [r.target],
                                    flashesOnly: true,
                                    edit: { kind: 'area', reductionPercent: 0 },
                                  })[0]?.input
                                : null);
                            if (geometry) {
                              onFit?.(geometry);
                              if (preview && owner)
                                onOverlay({
                                  layerId: layer.id,
                                  owner,
                                  preview: preview
                                    ? { ...preview, geometry }
                                    : {
                                        geometry,
                                        removed: geometry,
                                        inserted: geometry,
                                        unchanged: geometry,
                                        removalMask: geometry,
                                        sets: 1,
                                        warnings: [],
                                        minimumGapMm: null,
                                      },
                                  view: 'result',
                                });
                            }
                          }}
                        >
                          {r.target}
                        </button>
                      </td>
                      <td>
                        {r.component || 'unavailable'} / {r.family || 'unavailable'}
                      </td>
                      <td>
                        {r.status}: {r.note}; overrides {r.overrides.join(', ') || 'none'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>
              Previous assignments
            </button>
            <button
              type="button"
              disabled={(page + 1) * 20 >= filteredRows.length}
              onClick={() => setPage(page + 1)}
            >
              Next assignments
            </button>
          </StencilDockPanel>
        </>
      )}
      {adjust && (
        <section>
          <h4>Saved batch manufacturing notes</h4>
          <label>
            Step regions
            <textarea
              aria-label="Batch step-region notes"
              maxLength={4000}
              value={manufacturing?.stepRegions ?? ''}
              onChange={(e) =>
                setSavedNotes({
                  stepRegions: e.target.value,
                  wallTaper: manufacturing?.wallTaper ?? '',
                })
              }
            />
          </label>
          <label>
            Wall taper
            <textarea
              aria-label="Batch wall-taper notes"
              maxLength={4000}
              value={manufacturing?.wallTaper ?? ''}
              onChange={(e) =>
                setSavedNotes({
                  stepRegions: manufacturing?.stepRegions ?? '',
                  wallTaper: e.target.value,
                })
              }
            />
          </label>
        </section>
      )}
      {(preview?.report ?? (reportOwner.current === owner ? assignmentReport : null)) && !stale && (
        <StencilReportPanel
          report={
            (preview?.report ??
              assignmentReport) as import('../artwork/stencil-report').PortableStencilReport
          }
          onFindings={
            onFit &&
            ((findings) => {
              if (!owner) return;
              // Dry-run checks describe current artwork; batch checks describe the full batch result.
              const geometry = preview?.report ? preview.geometry : owner;
              onOverlay({
                layerId: layer.id,
                owner,
                preview: { geometry },
                view: 'result',
                findingPoints: findings.map((finding) => finding.point),
              });
              onFit(geometry, findings);
            })
          }
          onTarget={(id) => {
            if (!input || !owner) return;
            const output =
              preview?.targetRows?.find((r) => r.id === id)?.output ??
              stencilOperands(input, {
                version: 1,
                mode,
                targets: [id],
                flashesOnly: true,
                edit: { kind: 'area', reductionPercent: 0 },
              })[0]?.input;
            if (output) {
              onFit?.(output);
              if (preview)
                onOverlay({
                  layerId: layer.id,
                  owner,
                  preview: { ...preview, geometry: output },
                  view: 'result',
                });
            }
          }}
        />
      )}
      {active && footerHost ? createPortal(actions, footerHost) : actions}
      <p role="status">{status}</p>
      <p>
        Optional ODB++/IPC-2581/BOM readers are outside this workflow. Component names and process
        suitability require your review.
      </p>
    </section>
  );
}
