export interface MapPdfArrowheads {
  readonly visible: boolean;
  // A percentage of the original map arrowhead, including its cap on short leaders.
  readonly sizePercent: number;
}

export const defaultMapPdfArrowheads: MapPdfArrowheads = { visible: true, sizePercent: 33 };

export interface MapPdfOptions {
  readonly strokeWidthMm?: number;
  readonly arrowheads?: MapPdfArrowheads;
}
