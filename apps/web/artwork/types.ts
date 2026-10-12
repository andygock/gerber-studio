import type { GeometryDocument } from '@gerber-studio/geometry';

export type ArtworkAction = 'copy' | 'cut' | 'copyToNew' | 'moveToNew';
export interface ArtworkEditing {
  readonly disabled: boolean;
  readonly canPaste?: boolean;
  readonly canCreate?: boolean;
  readonly onPaste?: () => void;
  readonly onAction: (
    action: ArtworkAction,
    layerId: string,
    geometry: GeometryDocument,
    ids: readonly string[],
  ) => void;
}

export function isEditingText(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !!target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
  );
}
