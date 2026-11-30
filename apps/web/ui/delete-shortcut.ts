import type { KeyboardEvent } from 'react';

// Bind Delete to a focused deletion control and use Shift to skip its confirmation.
export function handleDeleteKey(event: KeyboardEvent, request: (skip: boolean) => void) {
  if (
    event.key !== 'Delete' ||
    event.nativeEvent.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey
  )
    return;
  event.preventDefault();
  event.stopPropagation();
  // Holding Delete must not confirm a prompt or delete another item after focus moves.
  if (!event.repeat) request(event.shiftKey);
}
