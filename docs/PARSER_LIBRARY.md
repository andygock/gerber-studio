# Standalone reusable Gerber parser library contract

**Status:** M06 extends the portable public parser to 0.2.0 with typed advanced commands, bounded nested AB and attribute fields; M02 established lossless syntax/spans, standard AD validation, compatibility FS formats, extended/macro statements, limits and structured diagnostics. Packed Node ESM, strict types and browser bundle/isolated VM tests pass. See the package README for scope and limits; advanced geometry is not parser support.

## Purpose and ownership

Publishable TypeScript package: `@gerber-studio/gerber-parser` (working name; final published name must be checked for availability). Located at `packages/gerber-parser`. This package owns **Gerber syntax only**: lexing, parsing, typed commands/AST, source positions, errors and metadata. It must not compute copper polygons, aperture sweeps, layer compositing, SVG, DXF, React views or Next.js route handlers.

`packages/gerber-interpreter` depends on the public `@gerber-studio/gerber-parser` API and converts parsed commands into semantic state/geometry requests. `apps/web` uses the import adapter and interpreter, not internal parser files. Keep parser output independent of renderer implementation.

## Initial public API (proposed TypeScript contract)

```typescript
export type GerberSource = string | Uint8Array;

export interface SourceSpan {
  startOffset: number;
  endOffset: number;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

export interface GerberDiagnostic {
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  span?: SourceSpan;
}

export type GerberCommand =
  | { kind: 'operation'; /* typed X/Y/I/J/D codes, raw lexemes and span */ }
  | { kind: 'parameter'; /* typed FS/MO/AD/AM/LP/... parameter */ }
  | { kind: 'comment'; /* text and span */ }
  | { kind: 'unknown'; /* raw command and span; never silently lost */ };

export interface GerberParseResult {
  commands: readonly GerberCommand[];
  diagnostics: readonly GerberDiagnostic[];
  sourceInfo: { encoding: 'ascii-compatible'; length: number };
}

export function parseGerber(
  source: GerberSource,
  options?: { strict?: boolean }
): GerberParseResult;
```

*Illustrative public types. M00 must document exact discriminated unions, how Gerber extended `%...%` blocks and macros are represented, encoding policy and offset semantics. Do not leave `any` or ambiguous comment-only fields in the implemented declarations.*

The parser should preserve numeric lexemes and source formatting, rather than prematurely turning all coordinates into floating-point millimetres. The interpreter owns format-dependent coordinate interpretation and modal state. Include stable machine-readable diagnostic codes and complete-input consumption. Strict mode must diagnose unsupported syntax; permissive mode may preserve unknown instructions but must never turn unknown geometry-changing commands into successful geometry.

## Runtime and dependency rules

- Pure TypeScript/JavaScript, ESM and type declarations, `exports` map, `sideEffects: false` where demonstrably true.
- Runs in Node and evergreen browsers without `window`, `document`, `fs`, `Buffer` or Next.js imports in the shared parser runtime.
- No dependency on `apps/`, `packages/geometry`, `packages/renderer`, `exporter-svg`, `exporter-dxf`, or a browser file picker.
- No global mutable parser state; safe to parse multiple files independently and concurrently.
- No network calls, telemetry, runtime file I/O or automatic file persistence.
- Source may be string or `Uint8Array`. Import adapters convert `File`/`Blob`/ZIP entries into parser input.
- For huge inputs, investigate a separate `parseGerberStream` API only after its incremental-state semantics are tested. Do not promise streaming in the first release.
- Keep adopted third-party parser dependencies behind the package boundary; record licence, feature coverage and external distribution suitability.
- Maintain a changelog and SemVer policy; incompatible command/AST changes require a documented version boundary after the first stable release.

## Docs and examples

- `packages/gerber-parser/README.md`: installation, examples, supported syntax, error handling and limits.
- `examples/parser-consumer/`: **standalone TypeScript and Node example** importing only the built package by its package name, reading a provided Gerber string and printing typed parsed commands/diagnostics. Add a browser bundling smoke example or integration test.
- Generated `.d.ts` declarations included in a `pnpm pack` tarball; verify `exports` resolves in Node ESM and an independent consumer project.
- Keep tests on parser commands and spans separately from interpreter/geometry expectations. Multiple Gerber sources are parsed by independent parser calls, never merged into a single parse stream.

## Required tests and gates

1. Unit tests: valid/invalid syntax, source spans, comments, coordinate lexemes, extended parameter blocks, aperture macros, diagnostics and complete-input consumption.
2. Statelessness: parse A, B, A and verify identical results for both A runs; parallel calls yield isolated results.
3. Portability: standalone consumer installation from `pnpm pack`, Node ESM import, browser/Vite bundling with no accidental Node-only dependency.
4. Package architecture: dependency-boundary test rejects imports from `apps/`, `gerber-interpreter`, `geometry` or exporters.
5. Determinism: identical input/options result in equivalent AST and diagnostics; no hidden global state.
6. Error robustness: malformed inputs and fuzzed command streams return structured diagnostics, not uncaught hangs or silently accepted truncation.
7. Version/export surface: public imports use package exports only, type declarations compile under `strict`, published files exclude proprietary fixtures/secrets.
8. **M01 gate:** parse a basic fixture through the external package consumer and use the same package from the web interpreter. **M02 gate:** comprehensive parser-specific tests and Node/browser packaging smoke tests pass.

## Independent fixtures

For syntax expectations, create separate tables of raw input → expected typed commands, spans and diagnostics derived from Ucamco grammar/spec, reviewed independently of parser code. Do not use parser output as the golden AST. Keep fixture approval process under `docs/REFERENCE_FIXTURES.md`.

## M06 public AST compatibility

Version 0.2.0 keeps raw bodies/spans and adds required discriminated fields for AB/SR/LM/LR/LS/TF/TA/TO/TD. Reader code using code/body remains valid; constructors of advanced parameter objects must supply the new fields. AM expressions remain lossless and accept specification whitespace/newlines; evaluation and primitive semantics stay in the interpreter. Package Node ESM/declarations/browser bundle remain standalone with no converter dependencies.

M08 legacy follow-up: parser0.3.0 adds portable historical image/control AST, explicit decimal/no-suppression lexemes and a default compatibility policy with modern-only option. Typed recognition is separate from geometry. Packed installation, Node ESM, declarations and isolated browser bundle checks pass.

2026-10-12 compatibility follow-up: default legacy mode accepts uniquely named X/Y/I/J words in any order between leading G controls and a final D operation, preserving raw source/spans/numeric lexemes and issuing FIELD_ORDER warnings. Modern-only mode keeps canonical ordering; duplicates, misplaced controls/operations and invalid offset use remain errors. The independent syntax table and gerbv canonical/permuted F001/F008 equality evidence are hash-registered under tests/fixtures/syntax. Geometry remains outside the parser. Packed offline Node/strict declarations/isolated browser consumer checks explicitly exercise this new policy; no converter dependencies were added.
