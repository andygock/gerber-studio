import type { ProcessingProgress } from '@gerber-studio/geometry';

/** Percent is local to a known stage, never an estimate of remaining import time. */
export function progressPercent(progress?: ProcessingProgress): number | undefined {
  if (
    !progress ||
    !Number.isSafeInteger(progress.completed) ||
    !Number.isSafeInteger(progress.total) ||
    progress.total <= 0 ||
    progress.completed < 0 ||
    progress.completed > progress.total
  )
    // Undefined selects an indeterminate native progress bar rather than displaying misleading zero progress.
    return undefined;
  return Math.floor((progress.completed / progress.total) * 100);
}
