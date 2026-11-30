// Profiles describe 2D navigation only. Model orbit never silently becomes a pan or artwork rotation.
export const navigationProfileIds = ['autocad', 'solidworks', 'fusion360', 'altium'] as const;
export type NavigationProfileId = (typeof navigationProfileIds)[number];
export type NavigationAction =
  | 'fit'
  | 'previous'
  | 'window'
  | 'selected'
  | 'zoomIn'
  | 'zoomOut'
  | 'grid'
  | 'snap'
  | StencilShortcutAction;
export interface NavigationSettings {
  profile: NavigationProfileId;
  reverseZoom: boolean;
  zoomSpeed: number;
  // Overrides use a small action vocabulary and canonical chords, never executable user code.
  bindings: Partial<Record<NavigationAction, string>>;
}
export interface NavigationProfile {
  label: string;
  pan: 'middle' | 'ctrl-middle' | 'right';
  wheel: 'zoom' | 'scroll';
  forwardZoom: 'in' | 'out';
  doubleMiddleFit: boolean;
  selection: 'autocad' | 'ctrl' | 'shift';
  bindings: Partial<Record<NavigationAction, string>>;
  note: string;
}
export const navigationProfiles: Record<NavigationProfileId, NavigationProfile> = {
  autocad: {
    label: 'AutoCAD',
    pan: 'middle',
    wheel: 'zoom',
    forwardZoom: 'in',
    doubleMiddleFit: true,
    selection: 'autocad',
    bindings: { fit: 'F', previous: 'Z P', window: 'Z W', selected: 'Z O', grid: 'F7', snap: 'F3' },
    note: 'Middle drag pans; wheel zooms; double middle fits. Shift removes from selection. F is a browser-friendly Fit extension.',
  },
  solidworks: {
    label: 'SOLIDWORKS',
    pan: 'ctrl-middle',
    wheel: 'zoom',
    forwardZoom: 'out',
    doubleMiddleFit: false,
    selection: 'ctrl',
    bindings: { fit: 'F', zoomIn: 'Shift+Z', zoomOut: 'Z' },
    note: 'Ctrl+middle drag pans; Shift+middle drag zooms; wheel zooms; F fits. Uses model-view pan modifiers; 3D rotation is unavailable.',
  },
  fusion360: {
    label: 'Fusion 360',
    pan: 'middle',
    wheel: 'zoom',
    forwardZoom: 'in',
    doubleMiddleFit: true,
    selection: 'ctrl',
    bindings: { fit: 'F6' },
    note: 'Middle drag pans; wheel zooms; double middle fits. F6 uses the documented Electronics workspace shortcut; 3D orbit is unavailable.',
  },
  altium: {
    label: 'Altium Designer',
    pan: 'right',
    wheel: 'scroll',
    forwardZoom: 'in',
    doubleMiddleFit: false,
    selection: 'shift',
    bindings: { fit: 'V F', zoomIn: 'PageUp', zoomOut: 'PageDown' },
    note: 'Right drag pans; wheel scrolls; Shift+wheel scrolls horizontally; Ctrl+wheel zooms; V then F fits visible artwork.',
  },
};
export const defaultNavigation: NavigationSettings = {
  profile: 'autocad',
  reverseZoom: false,
  zoomSpeed: 1,
  bindings: {},
};
export const stencilPresetSlots = ['stencilPreset1', 'stencilPreset2', 'stencilPreset3'] as const;
export const stencilShortcutLabels = {
  findStencilPreset: 'Find stencil preset',
  repeatStencilEdit: 'Repeat last stencil edit',
  stencilPreset1: 'Stencil preset 1',
  stencilPreset2: 'Stencil preset 2',
  stencilPreset3: 'Stencil preset 3',
} as const;
export type StencilShortcutAction = keyof typeof stencilShortcutLabels;

export const navigationActions: readonly NavigationAction[] = [
  'fit',
  'previous',
  'window',
  'selected',
  'zoomIn',
  'zoomOut',
  'grid',
  'snap',
  'findStencilPreset',
  'repeatStencilEdit',
  ...stencilPresetSlots,
];
// Restrict overrides to one/two key chords. This also bounds storage and avoids ambiguous text parsing.
export function validNavigationBinding(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 48 &&
    /^(?:(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|PageUp|PageDown|Home|End|\+|-))(?: (?:(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|PageUp|PageDown|Home|End|\+|-)))?$/.test(
      value,
    )
  );
}
export function normaliseNavigation(value: unknown): NavigationSettings {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const bindings: NavigationSettings['bindings'] = {};
  const supplied =
    input.bindings && typeof input.bindings === 'object'
      ? (input.bindings as Record<string, unknown>)
      : {};
  const settings: NavigationSettings = {
    profile: navigationProfileIds.includes(input.profile as NavigationProfileId)
      ? (input.profile as NavigationProfileId)
      : 'autocad',
    reverseZoom: input.reverseZoom === true,
    zoomSpeed:
      typeof input.zoomSpeed === 'number' &&
      Number.isFinite(input.zoomSpeed) &&
      input.zoomSpeed >= 0.1 &&
      input.zoomSpeed <= 5
        ? input.zoomSpeed
        : 1,
    bindings,
  };
  // Revalidate stored overrides as well as editor input. Drop only the conflicting override, keeping
  // unrelated preferences and the documented preset intact; application Save/Undo keys keep priority.
  for (const action of navigationActions) {
    const binding = supplied[action];
    if (!validNavigationBinding(binding) && binding !== '') continue;
    bindings[action] = binding;
    if (bindingConflicts(settings).length) delete bindings[action];
  }
  return settings;
}
export function effectiveBindings(settings: NavigationSettings) {
  return {
    zoomIn: '+',
    zoomOut: '-',
    ...navigationProfiles[settings.profile].bindings,
    ...settings.bindings,
  };
}

export const commandFocusShortcut = 'Double Tab';
export const moveToNewLayerShortcut = 'M N';
// Canvas context-menu chords are handled before the configurable shortcut resolver.
const reservedCanvasShortcuts = ['Shift+F10', 'Ctrl+Shift+F10'];
export const fixedMenuShortcuts: Readonly<Record<string, string>> = {
  'Open project…': 'Ctrl+O',
  'Save project': 'Ctrl+S',
  'Save project as…': 'Ctrl+Shift+S',
  Undo: 'Ctrl+Z',
  Redo: 'Ctrl+Shift+Z',
  'Copy artwork': 'Ctrl+C',
  'Cut artwork': 'Ctrl+X',
  'Paste artwork': 'Ctrl+V',
  'Clear selection': 'Ctrl+D',
  'Delete artwork': 'Delete',
  'Move to new layer': moveToNewLayerShortcut,
};
// One action-name adapter joins the existing command/menu model to profile action IDs. An explicit
// empty override must remain empty, so disabled shortcuts never reappear as misleading hints.
export function navigationMenuShortcut(
  settings: NavigationSettings,
  label: string,
): string | undefined {
  const action: Record<string, NavigationAction> = {
    'Fit all': 'fit',
    'Zoom previous': 'previous',
    'Zoom window': 'window',
    'Zoom selected': 'selected',
    'Zoom in': 'zoomIn',
    'Zoom out': 'zoomOut',
    Grid: 'grid',
    'Snap to geometry': 'snap',
    'Find stencil preset': 'findStencilPreset',
    'Repeat last stencil edit': 'repeatStencilEdit',
  };
  const id = action[label];
  if (id) {
    const binding = effectiveBindings(settings)[id];
    if (binding !== undefined) return binding;
    if (id === 'zoomIn') return '+';
    if (id === 'zoomOut') return '-';
  }
  return fixedMenuShortcuts[label];
}
export function bindingConflicts(settings: NavigationSettings): string[] {
  const entries = Object.entries(effectiveBindings(settings)).filter(([, value]) => value);
  return [
    ...entries.flatMap(([action, value]) =>
      [
        ...Object.entries(fixedMenuShortcuts),
        ...reservedCanvasShortcuts.map((key) => [key, key] as const),
      ]
        .filter(
          ([, other]) =>
            other === value || value?.startsWith(`${other} `) || other.startsWith(`${value} `),
        )
        .map(([other]) => `${action} / ${other}: ${value}`),
    ),
    ...entries.flatMap(([action, value], index) =>
      entries
        .slice(index + 1)
        .filter(
          ([, other]) =>
            other === value || other?.startsWith(`${value} `) || value?.startsWith(`${other} `),
        )
        .map(([other]) => `${action} / ${other}: ${value}`),
    ),
  ];
}
export function keyChord(event: {
  key: string;
  ctrlKey: boolean;
  metaKey?: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): string {
  const key =
    event.key === '=' ? '+' : event.key.length === 1 ? event.key.toUpperCase() : event.key;
  return `${event.ctrlKey || event.metaKey ? 'Ctrl+' : ''}${event.altKey ? 'Alt+' : ''}${event.shiftKey && key !== '+' ? 'Shift+' : ''}${key}`;
}
export function wheelPixels(
  event: { deltaX: number; deltaY: number; deltaMode: number },
  height: number,
) {
  // DOM wheel deltas can be pixels, lines or pages. Bound unusually large/device-generated bursts.
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
  return {
    x: Math.max(-1000, Math.min(1000, event.deltaX * unit)),
    y: Math.max(-1000, Math.min(1000, event.deltaY * unit)),
  };
}
export function wheelZoomFactor(settings: NavigationSettings, delta: number): number {
  const sign =
    (navigationProfiles[settings.profile].forwardZoom === 'in' ? 1 : -1) *
    (settings.reverseZoom ? -1 : 1);
  return Math.exp(-delta * 0.002 * settings.zoomSpeed * sign);
}

export function pointerNavigation(
  profile: NavigationProfileId,
  event: {
    button: number;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    metaKey?: boolean;
  },
): 'pan' | 'zoom' | null {
  if (event.altKey || event.metaKey) return null;
  if (profile === 'solidworks' && event.button === 1) {
    if (event.shiftKey && !event.ctrlKey) return 'zoom';
    if (event.ctrlKey && !event.shiftKey) return 'pan';
    return null;
  }
  if (event.shiftKey || event.ctrlKey) return null;
  return event.button === (navigationProfiles[profile].pan === 'right' ? 2 : 1) ? 'pan' : null;
}

// Sequences expire and reset on unmatched input. Matching is canvas-scoped; text fields never enter here.
export function resolveNavigationKey(
  settings: NavigationSettings,
  chord: string,
  pending: { chord: string; time: number } | null,
  now: number,
  allowMoveToNew = false,
  allowStencil = false,
): {
  action: NavigationAction | 'moveToNew' | null;
  pending: { chord: string; time: number } | null;
  handled: boolean;
} {
  // Stencil mappings are idle-canvas actions and must leave active tool input alone.
  const entries = Object.entries(effectiveBindings(settings)).filter(
    ([action, value]) => value && (allowStencil || !Object.hasOwn(stencilShortcutLabels, action)),
  );
  if (allowMoveToNew) entries.push(['moveToNew', moveToNewLayerShortcut]);
  const sequence = pending && now - pending.time < 1200 ? `${pending.chord} ${chord}` : chord;
  const match =
    entries.find(([, binding]) => binding === sequence) ??
    entries.find(([, binding]) => binding === chord);
  if (match)
    return { action: match[0] as NavigationAction | 'moveToNew', pending: null, handled: true };
  if (entries.some(([, binding]) => binding?.startsWith(`${chord} `)))
    return { action: null, pending: { chord, time: now }, handled: true };
  // Altium V D is an equivalent fit adaptation: this application has no separate board/document frame.
  if (
    settings.profile === 'altium' &&
    sequence === 'V D' &&
    effectiveBindings(settings).fit === 'V F'
  )
    return { action: 'fit', pending: null, handled: true };
  return { action: null, pending: null, handled: false };
}
