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

// Editable drafting operands are world-mm definitions, separate from their Boolean-resolved material.
// Angles are counter-clockwise degrees. Rectangle origin is its local lower-left corner; polygon radius
// is the circumradius. Open polylines use round caps/joins with an explicit physical width.
export type DrawingPrimitive =
  | {
      readonly kind: 'line' | 'polyline';
      readonly points: readonly PointMm[];
      readonly width: number;
      readonly closed: boolean;
    }
  | {
      readonly kind: 'rectangle';
      readonly origin: PointMm;
      readonly width: number;
      readonly height: number;
      readonly angle: number;
    }
  | { readonly kind: 'circle'; readonly centre: PointMm; readonly radius: number }
  | {
      readonly kind: 'polygon';
      readonly centre: PointMm;
      readonly radius: number;
      readonly sides: number;
      readonly angle: number;
    };
// Array counts include the seed. Rectangular pitches follow the stored local angle in the world-mm frame.
export type DrawingArray =
  | {
      readonly kind: 'rectangular';
      readonly rows: number;
      readonly columns: number;
      readonly rowPitch: number;
      readonly columnPitch: number;
      readonly angle: number;
    }
  | {
      readonly kind: 'polar';
      readonly count: number;
      readonly centre: PointMm;
      readonly sweep: number;
      readonly rotateItems: boolean;
    };
export interface DrawingDefinition {
  readonly id: string;
  readonly enabled: boolean;
  readonly polarity: 'dark' | 'clear';
  readonly primitive: DrawingPrimitive;
  readonly array?: DrawingArray;
  // References retain editable operands; each source contributes through its result instead of twice.
  readonly boolean?: {
    readonly operation: 'union' | 'subtract' | 'intersect' | 'xor';
    readonly operands: readonly [string, string];
  };
}
// Capture definition, attributes and transform at command execution; later modal changes must not mutate
// provenance.
export interface ObjectAttributeSnapshot {
  // D03 placement datum; absent for sweeps, regions and aperture blocks. Replay uses only resolved
  // sourceOperations snapshots, whose origins include repeat/image placement in final world mm.
  // Historical object snapshots may precede that placement; aperture transforms remain local to the origin.
  readonly flash?: {
    readonly origin: PointMm;
    readonly mirror: 'N' | 'X' | 'Y' | 'XY';
    readonly rotation: number;
    readonly scale: number;
  };
  // Blocks have a D03 placement for export but do not support single-aperture stencil replay.
  readonly blockFlashOrigin?: PointMm;
  // A placed operand's path through the enclosing block's contained snapshots.
  readonly blockPath?: readonly { readonly index: number; readonly origin?: PointMm }[];
  // Original G75 draw in source-axis millimetres, before image transforms.
  // Export must verify the resolved image before reusing these coordinates.
  readonly arcDraw?: {
    readonly start: PointMm;
    readonly end: PointMm;
    readonly offset: PointMm;
    readonly clockwise: boolean;
  };
  /** One continuous routed slot. Expanded source operations give each SR copy its own identifier. */
  readonly routPath?: number;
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
  readonly classificationSource?: 'attribute' | 'content' | 'filename' | 'manual' | 'unknown';
  readonly displayName: string;
  readonly source: GerberSource;
  // Missing in older projects means Gerber. SVG source is historical XML, never Gerber provenance.
  readonly sourceFormat?: 'gerber' | 'svg' | 'excellon';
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
  readonly loadTiming?: {
    readonly totalMs: number;
    readonly phases: readonly { readonly label: string; readonly durationMs: number }[];
  };
  readonly processingMs?: number;
  readonly artworkEdited?: boolean;
  readonly artworkReplacementBase?: Geometry | null;
  readonly artworkReplacements?: readonly ArtworkReplacement<Geometry>[];
  // Ordered drawing replay retains a fixed baseline; independent material edits bake these operands.
  readonly drawingBase?: Geometry | null;
  readonly drawings?: readonly DrawingDefinition[];
  readonly objectMetadata?: readonly ObjectAttributeSnapshot[];
}

/** Layers retain absolute millimetre coordinates; ordering only changes visual stacking. */
export interface BoardDocument<Geometry> {
  readonly id: string;
  readonly worldUnits: 'mm';
  readonly layers: readonly BoardLayer<Geometry>[];
  readonly boundsMm: BoundsMm | null;
}
