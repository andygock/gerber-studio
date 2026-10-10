import type {
  GerberDiagnostic,
  GerberParseResult,
  GerberSource,
} from '@gerber-studio/gerber-parser';

export interface PointMm {
  readonly x: number;
  readonly y: number;
}
export interface BoundsMm {
  readonly min: PointMm;
  readonly max: PointMm;
}

/** The generic is replaced by immutable resolved geometry in M01, without coupling the parser. */
export interface BoardLayer<Geometry> {
  readonly id: string;
  readonly sourceName: string;
  readonly displayName: string;
  readonly source: GerberSource;
  readonly sourceUnits: 'mm' | 'in' | null;
  readonly attributes: Readonly<Record<string, readonly string[]>>;
  readonly diagnostics: readonly GerberDiagnostic[];
  readonly state: 'pending' | 'ready' | 'error';
  readonly parseResult: GerberParseResult | null;
  readonly geometry: Geometry | null;
  readonly boundsMm: BoundsMm | null;
  readonly visible: boolean;
  readonly colour: string;
  readonly opacity: number;
}

/** Layers retain absolute millimetre coordinates; ordering only changes visual stacking. */
export interface BoardDocument<Geometry> {
  readonly id: string;
  readonly worldUnits: 'mm';
  readonly layers: readonly BoardLayer<Geometry>[];
  readonly boundsMm: BoundsMm | null;
}
