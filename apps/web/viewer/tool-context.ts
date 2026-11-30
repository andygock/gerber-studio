// Dock activation follows the current selection and tool state. Menu commands can start a new tool session.
// Matching remains the material selection entry point; Properties opens from tool commands.
export interface ToolContext {
  readonly library?: boolean;
  readonly centroids?: boolean;
  readonly material: boolean;
  readonly selected: boolean;
  readonly canStencil?: boolean;
  readonly canReplace: boolean;
  readonly replacements: boolean;
  readonly replacementPending: boolean;
  readonly inspected: boolean;
  readonly dCodes: boolean;
  readonly comparableLayers: number;
}

// Potential choices are stored separately from their availability on the current board.
export const toolTabIds = [
  'library',
  'stencil',
  'comparison',
  'dcodes',
  'matching',
  'replacement',
  'inspect',
  'properties',
  'centroids',
] as const;

// An undefined reason means the tab can be activated. Use this for both activation and tooltip text.
export function unavailableToolTabs(
  context: ToolContext,
): Record<(typeof toolTabIds)[number], string | undefined> {
  const hasReplacementTarget =
    context.selected || context.replacements || context.replacementPending;
  return {
    library: context.library ? undefined : 'The aperture library is unavailable in this workspace.',
    // Source flashes and saved stencil operations are actionable without a resolved-material selection.
    stencil: !context.canStencil
      ? 'Stencil editing is unavailable in this workspace.'
      : context.selected || context.material || context.replacements
        ? undefined
        : 'Select an artwork object or make artwork visible to edit stencil openings.',
    comparison:
      context.comparableLayers >= 2 ? undefined : 'Load two artwork layers to compare them.',
    dcodes: context.dCodes ? undefined : 'Choose a Gerber layer with aperture definitions.',
    matching: context.material ? undefined : 'Show a layer with artwork to find matching shapes.',
    replacement: !context.canReplace
      ? 'Artwork replacement is unavailable in this workspace.'
      : hasReplacementTarget
        ? undefined
        : 'Select artwork to replace it, or choose a layer with an existing replacement.',
    inspect: context.selected || context.inspected ? undefined : 'Select artwork to inspect it.',
    properties: undefined,
    centroids: context.centroids ? undefined : 'Load artwork or import a pick and place file.',
  };
}
