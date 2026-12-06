// Public syntax-only contract: retain lexemes/spans; physical interpretation belongs downstream.
export type GerberSource = string | Uint8Array;

/** Offsets are zero-based UTF-16 indices; lines and columns are one-based. End is exclusive. */
export interface SourceSpan {
  readonly startOffset: number;
  readonly endOffset: number;
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}

export interface GerberDiagnostic {
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  readonly span?: SourceSpan;
}

// Preserve omitted axes and decimal spelling for modal, format-aware decoding by the interpreter.
export interface CoordinateLexemes {
  readonly x?: string;
  readonly y?: string;
  readonly i?: string;
  readonly j?: string;
}

interface CommandBase {
  readonly raw: string;
  readonly span: SourceSpan;
}

export type GerberParameter =
  | {
      readonly code: 'FS';
      readonly zeroSuppression: 'leading' | 'trailing' | 'none';
      readonly notation: 'absolute' | 'incremental';
      readonly x: readonly [number, number];
      readonly y: readonly [number, number];
    }
  | { readonly code: 'AS'; readonly axes: 'AXBY' | 'AYBX' }
  | { readonly code: 'IC'; readonly marker: 'AS' }
  | { readonly code: 'IN' | 'LN'; readonly name: string }
  | { readonly code: 'IP'; readonly polarity: 'positive' | 'negative' }
  | { readonly code: 'IR'; readonly rotation: 0 | 90 | 180 | 270 }
  | { readonly code: 'MI'; readonly a: boolean; readonly b: boolean }
  | { readonly code: 'SF' | 'OF'; readonly a: number; readonly b: number }
  | { readonly code: 'MO'; readonly units: 'mm' | 'in' }
  | {
      readonly code: 'AD';
      readonly aperture: string;
      readonly template: string;
      readonly modifiers: readonly string[];
    }
  | { readonly code: 'LP'; readonly polarity: 'dark' | 'clear' }
  | { readonly code: 'AM'; readonly name: string; readonly statements: readonly MacroStatement[] }
  | {
      readonly code: 'AB';
      readonly body: string;
      readonly action: 'open' | 'close';
      readonly aperture: string | null;
    }
  | {
      readonly code: 'SR';
      /** Historical zero-step identity marker without a matching explicit close. */
      readonly legacyIdentity?: true;
      readonly body: string;
      readonly repeat: {
        readonly xCount: number;
        readonly yCount: number;
        readonly xStep: string;
        readonly yStep: string;
      } | null;
    }
  | { readonly code: 'LM'; readonly body: string; readonly mirror: 'N' | 'X' | 'Y' | 'XY' }
  | { readonly code: 'LR' | 'LS'; readonly body: string; readonly value: number }
  | {
      readonly code: 'TF' | 'TA' | 'TO' | 'TD';
      readonly body: string;
      readonly name: string;
      readonly fields: readonly string[];
    };

/** Macro expressions stay lossless; evaluation belongs to the interpreter. */
export type MacroStatement =
  | {
      readonly kind: 'comment';
      readonly text: string;
      readonly raw: string;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'assignment';
      readonly variable: string;
      readonly expression: string;
      readonly raw: string;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'primitive';
      readonly code: string;
      readonly expressions: readonly string[];
      readonly raw: string;
      readonly span: SourceSpan;
    };

export type GerberCommand = CommandBase &
  (
    | {
        readonly kind: 'operation';
        readonly coordinates: CoordinateLexemes;
        readonly dCode?: string;
        readonly gCodes: readonly string[];
      }
    | {
        readonly kind: 'parameter';
        readonly parameter: GerberParameter;
        readonly blockSpan: SourceSpan;
      }
    | { readonly kind: 'comment'; readonly text: string }
    | { readonly kind: 'end'; readonly code: 'M00' | 'M02' }
    | { readonly kind: 'control'; readonly code: 'M01' }
    | { readonly kind: 'unknown'; readonly geometryImpact: 'unknown' }
  );

export interface GerberParseOptions {
  readonly strict?: boolean;
  /** Known historical syntax is accepted with warnings by default; unknowns stay unknown. */
  readonly allowLegacySyntax?: boolean;
  readonly maxSourceLength?: number;
  readonly maxCommands?: number;
  readonly maxDiagnostics?: number;
}
export interface GerberParseResult {
  readonly commands: readonly GerberCommand[];
  readonly diagnostics: readonly GerberDiagnostic[];
  readonly sourceInfo: { readonly encoding: 'ascii-compatible'; readonly length: number };
}

/** Stateless syntax API; coordinate interpretation belongs to the interpreter. */
export type GerberParser = (
  source: GerberSource,
  options?: GerberParseOptions,
) => GerberParseResult;
export const parserImplementationStatus = 'IMPLEMENTED' as const;

export { standardAttributeScope } from './attribute-names.js';
export { parseGerber } from './parse.js';
