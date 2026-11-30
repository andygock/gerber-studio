// Physical process information is recorded only. It does not alter the 2D artwork or uniform-foil maths.
export interface StencilManufacturingNotes {
  readonly stepRegions: string;
  readonly wallTaper: string;
}
export function validateManufacturingNotes(value: StencilManufacturingNotes): void {
  if (
    !value ||
    ![value.stepRegions, value.wallTaper].every((v) => typeof v === 'string' && v.length <= 4000)
  )
    throw new Error('Manufacturing notes must be text of at most 4000 characters per field.');
}
