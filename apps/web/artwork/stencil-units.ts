// Mixed recipes store the second term separately so existing single-unit recipes replay as saved.
export type MixedUnits<Key extends string> = Readonly<Partial<Record<Key, number>>>;

export function withMixedUnit<
  Key extends string,
  Edit extends { readonly mixedUnits?: MixedUnits<Key> },
>(edit: Edit, key: Key, value: number): Edit {
  const terms: Partial<Record<Key, number>> = { ...edit.mixedUnits };
  if (value === 0) delete terms[key];
  else terms[key] = value;
  // Omit unused terms so single-unit recipes remain portable to older versions.
  const { mixedUnits: _previous, ...rest } = edit;
  return { ...rest, ...(Object.keys(terms).length ? { mixedUnits: terms } : {}) } as Edit;
}

export function validateMixedUnits<Key extends string>(
  terms: MixedUnits<Key> | undefined,
  keys: readonly Key[],
): void {
  if (terms === undefined) return;
  if (
    !terms ||
    typeof terms !== 'object' ||
    Array.isArray(terms) ||
    Object.entries(terms).some(
      ([key, value]) =>
        !keys.includes(key as Key) ||
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        Math.abs(value) > 1000,
    )
  )
    throw new Error('Mixed stencil adjustments must be finite and within ±1000.');
}

// The percentage always refers to the target's specified reference span in its working frame.
export function mixedLength(
  primary: number,
  secondary: number | undefined,
  primaryIsPercent: boolean,
  reference: number,
): number {
  return primaryIsPercent
    ? (primary * reference) / 100 + (secondary ?? 0)
    : primary + ((secondary ?? 0) * reference) / 100;
}

// Display the same effective setting in both units without mutating its saved terms.
export function linkedStencilValues(
  primary: number,
  secondary: number | undefined,
  primaryIsPercent: boolean,
  span: number,
  areaReduction = false,
): readonly [number, number] {
  if (!(span > 0) || !Number.isFinite(primary)) return [primary, Number.NaN];
  if (areaReduction) {
    const delta = (Math.sqrt(1 - primary / 100) - 1) * span + (secondary ?? 0);
    const factor = 1 + delta / span;
    return [
      secondary === undefined ? primary : factor < 0 ? Number.NaN : 100 * (1 - factor ** 2),
      delta,
    ];
  }
  const mm = mixedLength(primary, secondary, primaryIsPercent, span);
  const percent = (100 * mm) / span;
  const [a, b] = primaryIsPercent ? [percent, mm] : [mm, percent];
  return [
    secondary === undefined ? primary : a,
    primary === 0 && secondary !== undefined ? secondary : b,
  ];
}
