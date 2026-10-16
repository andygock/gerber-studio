// Dock visibility follows actionable selection/operation state, not the existence of a menu command.
// Matching remains the material selection entry point; saved measurements/replacements retain management access.
export interface ToolContext {
  readonly library?: boolean;
  readonly material: boolean;
  readonly selected: boolean;
  readonly drawing: boolean;
  readonly selectedDrawing: boolean;
  readonly canMove: boolean;
  readonly canArray: boolean;
  readonly canStencil?: boolean;
  readonly canReplace: boolean;
  readonly replacements: boolean;
  readonly replacementPending: boolean;
  readonly inspected: boolean;
  readonly measuring: boolean;
  readonly measurements: boolean;
  readonly dCodes: boolean;
  readonly comparableLayers: number;
}
export function availableToolTabs(context: ToolContext): readonly string[] {
  return [
    ...(context.library ? ['library'] : []),
    // Source flashes and saved stencil operations are actionable without a resolved-material selection.
    ...(context.canStencil && (context.selected || context.material || context.replacements)
      ? ['stencil']
      : []),
    ...(context.canArray && (context.selected || context.selectedDrawing) ? ['array'] : []),
    ...(context.drawing ? ['drawing'] : []),
    ...(context.canMove && context.selected ? ['move'] : []),
    ...(context.comparableLayers >= 2 ? ['comparison'] : []),
    ...(context.dCodes ? ['dcodes'] : []),
    ...(context.material ? ['matching'] : []),
    ...(context.material ? ['stencilChecks'] : []),
    ...(context.canReplace &&
    (context.selected || context.replacements || context.replacementPending)
      ? ['replacement']
      : []),
    ...(context.selected || context.inspected ? ['inspect'] : []),
    ...(context.measuring || context.measurements ? ['measure'] : []),
  ];
}
