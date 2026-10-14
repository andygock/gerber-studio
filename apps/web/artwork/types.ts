import type { GeometryDocument } from '@gerber-studio/geometry';
import type {
  ArtworkReplacement,
  DrawingArray,
  DrawingDefinition,
  PointMm,
} from '@gerber-studio/shared';
import type { MenuAction } from '../viewer/MenuBar';

export type ArtworkAction = 'delete' | 'copy' | 'cut' | 'copyToNew' | 'moveToNew';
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
  readonly onMove?: (
    layerId: string,
    geometry: GeometryDocument,
    ids: readonly string[],
    offset: PointMm,
  ) => void;
  // Reference points are world mm; copy/paste placement uses the same stale-owner and Worker guards as move.
  readonly onCopyAt?: (
    layerId: string,
    geometry: GeometryDocument,
    ids: readonly string[],
    offset: PointMm,
    // Repeated COPY always uses the original subset; acknowledge the new target owner after publication.
    copied?: GeometryDocument,
  ) => GeometryDocument | undefined | Promise<GeometryDocument | undefined>;
  readonly onCopyBase?: (
    layerId: string,
    geometry: GeometryDocument,
    ids: readonly string[],
    base: PointMm,
  ) => void;
  readonly clipboardBase?: PointMm | undefined;
  readonly onPasteAt?: (point: PointMm) => void;
  readonly historyActions?: readonly MenuAction[];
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
