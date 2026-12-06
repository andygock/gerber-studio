import { readFileSync } from 'node:fs';
import { type ProcessingProgress, resolveExposures } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { progressPercent } from '../../apps/web/import/progress';
import type { WorkerRequest, WorkerResponse } from '../../apps/web/workers/protocol';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('real import progress', () => {
  it('calculates only known stage percentages and does not round incomplete work to 100%', () => {
    const progress = (completed: number, total: number) => ({ stage: 'Work', completed, total });
    expect(progressPercent(progress(0, 4))).toBe(0);
    expect(progressPercent(progress(1, 4))).toBe(25);
    expect(progressPercent(progress(9999, 10000))).toBe(99);
    expect(progressPercent(progress(4, 4))).toBe(100);
    for (const value of [
      undefined,
      progress(0, 0),
      progress(-1, 4),
      progress(5, 4),
      progress(1, NaN),
      progress(0.5, 1),
    ])
      expect(progressPercent(value)).toBeUndefined();
  });
  it('counts bounds queries and disjoint groups without changing geometry', () => {
    const exposures = Array.from({ length: 130 }, (_, index) => ({
      polarity: 'dark' as const,
      shape: { kind: 'rectangle' as const, centre: { x: index * 2, y: 0 }, width: 1, height: 1 },
    }));
    const updates: ProcessingProgress[] = [];
    const geometry = resolveExposures(exposures, undefined, (progress) => updates.push(progress));
    expect(geometry).toEqual(resolveExposures(exposures));
    expect(geometry.areaMm2).toBe(130);
    expect(updates).toContainEqual({
      stage: 'Checking operation overlaps',
      completed: 65,
      total: 130,
    });
    expect(updates).toContainEqual({
      stage: 'Checking operation overlaps',
      completed: 130,
      total: 130,
    });
    expect(updates.at(-1)).toEqual({
      stage: 'Resolving geometry groups',
      completed: 130,
      total: 130,
    });
  });

  it('reports command and Boolean operation counts while retaining approved hole geometry', () => {
    const source = readFileSync('tests/fixtures/gerber/f004-clear-hole.gbr', 'utf8');
    const updates: ProcessingProgress[] = [];
    const result = interpretGerber(source, {}, (progress) => updates.push(progress));
    expect(result).toEqual(interpretGerber(source));
    expect(result.geometry?.areaMm2).toBe(48);
    expect(result.geometry?.holes).toBe(1);
    expect(updates[0]).toEqual({ stage: 'Parsing source', completed: 0, total: source.length });
    expect(updates).toContainEqual({
      stage: 'Interpreting commands',
      completed: result.parseResult.commands.length,
      total: result.parseResult.commands.length,
    });
    expect(updates).toContainEqual({
      stage: 'Combining geometry operations',
      completed: 2,
      total: 2,
    });
    expect(updates.at(-1)).toEqual({ stage: 'Reconstructing contours', completed: 2, total: 2 });
  });

  it('does not report geometry work after an interpretation resource failure', () => {
    const source = readFileSync('tests/fixtures/gerber/f004-clear-hole.gbr', 'utf8');
    const updates: ProcessingProgress[] = [];
    const result = interpretGerber(source, { maxExpandedExposures: 1 }, (progress) =>
      updates.push(progress),
    );
    expect(result.geometry).toBeNull();
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === 'RESOURCE_LIMIT')).toBe(
      true,
    );
    const last = updates.at(-1);
    expect(last?.stage).toBe('Interpreting commands');
    expect(last?.completed).toBe(result.parseResult.commands.length);
    expect(updates.some((progress) => progress.stage === 'Checking geometry operations')).toBe(
      false,
    );
  });

  it('reports operations inside a connected group when other groups are separate', () => {
    const updates: ProcessingProgress[] = [];
    const geometry = resolveExposures(
      [0, 0.5, 4].map((x) => ({
        polarity: 'dark' as const,
        shape: { kind: 'rectangle' as const, centre: { x, y: 0 }, width: 1, height: 1 },
      })),
      undefined,
      (progress) => updates.push(progress),
    );
    expect(geometry.areaMm2).toBe(2.5);
    expect(updates).toContainEqual({
      stage: 'Geometry group 1/2 · Combining geometry operations',
      completed: 2,
      total: 2,
    });
    expect(updates.at(-1)).toEqual({ stage: 'Resolving geometry groups', completed: 2, total: 2 });
  });

  it('sends current counts when the Worker sampling interval elapses', async () => {
    const messages: WorkerResponse[] = [];
    const scope: {
      postMessage: (message: WorkerResponse) => void;
      onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
    } = {
      postMessage: (message) => messages.push(message),
      onmessage: null,
    };
    vi.stubGlobal('self', scope);
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 100));
    await import('../../apps/web/workers/gerber');
    const source = readFileSync('tests/fixtures/gerber/f004-clear-hole.gbr', 'utf8');
    scope.onmessage?.({ data: { source } } as MessageEvent<WorkerRequest>);
    expect(messages).toContainEqual({
      kind: 'progress',
      message: 'Combining geometry operations: 0/2',
      progress: { stage: 'Combining geometry operations', completed: 0, total: 2 },
    });
    expect(messages).toContainEqual({
      kind: 'progress',
      message: 'Combining geometry operations: 2/2',
      progress: { stage: 'Combining geometry operations', completed: 2, total: 2 },
    });
    expect(messages).toContainEqual(
      expect.objectContaining({
        kind: 'progress',
        message: 'Combining geometry operations: 1/2',
      }),
    );
    expect(messages.at(-1)?.kind).toBe('result');
  });
});
