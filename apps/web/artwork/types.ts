import type { GeometryDocument } from '@gerber-studio/geometry';
import type {
  ArtworkReplacement,
  DrawingArray,
  DrawingDefinition,
  PointMm,
} from '@gerber-studio/shared';
import type { MenuAction } from '../viewer/MenuBar';
import type { MirrorAxis } from './mirror';

export type ArtworkAction = 'delete' | 'copy' | 'cut';
export type PlacementKind = 'move' | 'copy' | 'moveToNew' | 'copyToNew';

// Resolved item IDs are local to their immutable layer geometry.
export interface ArtworkSelection {
  readonly layerId: string;
  readonly geometry: GeometryDocument;
  readonly ids: readonly string[];
}

// Viewer commands request edits; the application owns atomic board/history publication and busy-state guards.
export interface ArtworkEditing {
  readonly disabled: boolean;
  // Commit an acknowledged stencil preview only while its immutable layer owner is still current.
  readonly onStencil?: (
    layerId: string,
    expected: GeometryDocument,
    geometry: GeometryDocument,
    name: string,
  ) => Promise<boolean>;
  readonly onArray?: (
    layerId: string,
    expected: GeometryDocument,
    ids: readonly string[],
    array: DrawingArray,
  ) => Promise<boolean>;
  // Submit a complete immutable drawing list; the application publishes only a non-stale Worker result.
  readonly onDrawings?: (
    layerId: string,
    expected: GeometryDocument,
    drawings: readonly DrawingDefinition[],
  ) => Promise<boolean>;
  // Offsets are world millimetres; the session owner rejects stale geometry and publishes one history edit.
  // In-place placement requires an offset. A direct transfer omits it to retain world coordinates.
  readonly onPlace?: (
    kind: PlacementKind,
    targets: readonly ArtworkSelection[],
    offset?: PointMm,
    // Repeated COPY reuses the original subsets and receives the new owners in target order.
    copied?: readonly GeometryDocument[],
  ) => Promise<readonly GeometryDocument[] | undefined>;
  // One shared world-mm axis reflects all captured layer selections as a single history edit.
  readonly onMirror?: (
    targets: readonly ArtworkSelection[],
    axis: MirrorAxis,
    keepOriginals: boolean,
  ) => void;
  readonly onCopyBase?: (targets: readonly ArtworkSelection[], base: PointMm) => void;
  readonly clipboardBase?: PointMm | undefined;
  readonly onPasteAt?: (point: PointMm) => void;
  readonly onGerberAnchor?: (target: ArtworkSelection, point: PointMm) => boolean;
  readonly historyActions?: readonly MenuAction[];
  readonly describeUndoHistory?: () => string;
  readonly canPaste?: boolean;
  readonly hasClipboard?: boolean;
  readonly canCreate?: boolean;
  readonly onPaste?: () => void;
  // Reject a stale preview owner; return true only once the complete board/history edit has been published.
  readonly onReplacement?: (
    layerId: string,
    expectedGeometry: GeometryDocument,
    operation: ArtworkReplacement<GeometryDocument>,
    adjustId?: string,
  ) => Promise<boolean>;
  readonly onReplacementToggle?: (layerId: string, operationId: string) => void;
  readonly onAction: (
    action: ArtworkAction,
    layerId: string,
    geometry: GeometryDocument,
    ids: readonly string[],
  ) => void;
}

// Preserve native editing shortcuts inside text fields; non-text controls still permit artwork commands.
export function isEditingText(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const field = target.closest(
    'input, textarea, select, [contenteditable="true"], [contenteditable=""]',
  );
  if (field instanceof HTMLInputElement)
    return !['checkbox', 'radio', 'range', 'color', 'file', 'button', 'submit', 'reset'].includes(
      field.type,
    );
  return !!field;
}
