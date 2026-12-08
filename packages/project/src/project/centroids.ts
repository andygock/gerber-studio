import type { PointMm } from '@gerber-studio/shared';

export const centroidLimits = {
  files: 8,
  rows: 5_000,
  columns: 128,
  fields: 16,
  fieldLength: 256,
  fileBytes: 8 * 1024 * 1024,
  coordinateMm: 1_000_000,
};

// Keep source positions when blank rows are dropped or a quoted field spans several lines.
export type CentroidSourceRow = { cells: string[]; line: number };

// Positions are world millimetres with Y up. Headings are anticlockwise from +X.
export interface Centroid {
  readonly designator: string;
  readonly position: PointMm;
  readonly angle: number | null;
  readonly fields: readonly { label: string; value: string }[];
}

export interface CentroidSet {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly points: readonly Centroid[];
}
