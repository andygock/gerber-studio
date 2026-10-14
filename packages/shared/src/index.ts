import type {
  GerberDiagnostic,
  GerberParseResult,
  GerberSource,
  SourceSpan,
} from '@gerber-studio/gerber-parser';

// Board-space Cartesian coordinates in physical millimetres, with Y increasing upwards.
export interface PointMm {
  readonly x: number;
  readonly y: number;
}
export interface BoundsMm {
  readonly min: PointMm;
  readonly max: PointMm;
}
// Capture definition, attributes and transform at command execution; later modal changes must not mutate
// provenance.
export interface ObjectAttributeSnapshot {
  readonly span: SourceSpan;
  readonly polarity: 'dark' | 'clear';
  readonly aperture: number | null;
  readonly apertureAttributes: Readonly<Record<string, readonly string[]>>;
  readonly objectAttributes: Readonly<Record<string, readonly string[]>>;
  readonly contained?: readonly ObjectAttributeSnapshot[];
  readonly definition?: {
    readonly template: string;
    readonly modifiers: readonly string[];
    readonly units: 'mm' | 'in';
    readonly raw: string;
    readonly span?: SourceSpan;
  };
  readonly transform?: {
    readonly mirror: string;
    readonly rotation: number;
    readonly scale: number;
  };
}

/** Geometry stays generic so document/layer contracts do not couple the parser to a renderer. */
// Generic physical edit operands keep replacement replay independent of mutable selection IDs and web types.
export interface ArtworkReplacement<Geometry> {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly removalMask: Geometry;
  readonly inserted: Geometry;
  readonly inputGeometry: Geometry;
  /** Local edit recipe; never interpreted by core parser/exporter packages. */
  readonly recipe: string;
}

// Session layer: source remains historical after artwork edits; geometry/bounds are the current resolved
// authority.
// Error rows retain diagnostics without pretending that a null geometry is exportable artwork.
export interface BoardLayer<Geometry> {
  readonly id: string;
  readonly sourceName: string;
  readonly archivePath?: string;
  readonly classification?: string;
  readonly classificationSource?: 'attribute' | 'filename' | 'manual' | 'unknown';
  readonly displayName: string;
  readonly source: GerberSource;
  // Missing in older projects means Gerber. SVG source is historical XML, never Gerber provenance.
  readonly sourceFormat?: 'gerber' | 'svg';
  readonly sourceUnits: 'mm' | 'in' | null;
  // Historical import settings travel with each source; mixed sessions may contain older project inputs
  // and new imports made with a different application configuration. Core consumers never interpret them.
  readonly interpretationOptions?: Readonly<Record<string, unknown>>;
  readonly attributes: Readonly<Record<string, readonly string[]>>;
  readonly diagnostics: readonly GerberDiagnostic[];
  readonly state: 'pending' | 'ready' | 'error';
  readonly parseResult: GerberParseResult | null;
  readonly geometry: Geometry | null;
  readonly boundsMm: BoundsMm | null;
  readonly visible: boolean;
  // Preview-only presentation; absent in older projects means filled artwork. Export modes remain explicit.
  readonly viewMode?: 'filled' | 'outlines';
  readonly colour: string;
  readonly opacity: number;
  readonly processingMs?: number;
  readonly artworkEdited?: boolean;
  readonly artworkReplacementBase?: Geometry | null;
  readonly artworkReplacements?: readonly ArtworkReplacement<Geometry>[];
  readonly objectMetadata?: readonly ObjectAttributeSnapshot[];
}

/** Layers retain absolute millimetre coordinates; ordering only changes visual stacking. */
export interface BoardDocument<Geometry> {
  readonly id: string;
  readonly worldUnits: 'mm';
  readonly layers: readonly BoardLayer<Geometry>[];
  readonly boundsMm: BoundsMm | null;
}
