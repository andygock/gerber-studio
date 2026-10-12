import type { GerberSource } from '@gerber-studio/gerber-parser';

export interface ImportedSource {
  readonly id: string;
  readonly name: string;
  readonly content: GerberSource;
}
export interface ImportIssue {
  readonly name: string;
  readonly code: string;
  readonly message: string;
}
// Keep accepted inputs and read/admission failures separate before file-local syntax interpretation.
export interface ImportBatch {
  readonly sources: readonly ImportedSource[];
  readonly issues: readonly ImportIssue[];
}
export interface ImportLimits {
  readonly maxFiles: number;
  readonly maxFileBytes: number;
  readonly maxTotalBytes: number;
}

/** DOM/File decoding stays in the web adapter; every accepted source is parsed separately. */
export type WebImportAdapter = (
  files: readonly File[],
  limits: ImportLimits,
  signal: AbortSignal,
) => Promise<ImportBatch>;
