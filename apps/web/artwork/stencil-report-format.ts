const measurementFormat = new Intl.NumberFormat('en-AU', {
  maximumSignificantDigits: 4,
  useGrouping: false,
});

// Format at the presentation boundary so small non-zero uncertainties survive without changing check inputs.
export function formatStencilMeasurement(value: number | null | undefined): string {
  return value == null ? 'unavailable' : measurementFormat.format(value === 0 ? 0 : value);
}
