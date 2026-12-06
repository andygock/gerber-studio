# Standalone reusable Gerber parser library contract

The standalone parser provides typed syntax, source spans, validation and compatibility diagnostics. A separate package consumer verifies Node ESM, strict declarations and browser bundling.

## Purpose and ownership

Publishable TypeScript package: `@gerber-studio/gerber-parser`. Located at `packages/gerber-parser`. This package owns **Gerber syntax only**: lexing, parsing, typed commands/AST, source positions, errors and metadata. It must not compute copper polygons, aperture sweeps, layer compositing, SVG, DXF, React views or Next.js route handlers.

`packages/gerber-interpreter` depends on the public `@gerber-studio/gerber-parser` API and converts parsed commands into semantic state/geometry requests. `apps/web` uses the import adapter and interpreter, not internal parser files. Keep parser output independent of renderer implementation.

The parser preserves numeric lexemes and source formatting. The interpreter owns format-dependent coordinate interpretation and modal state. The parser consumes the complete input or reports an error, and provides stable diagnostic codes. Strict parsing reports unknown commands as errors. Permissive parsing preserves them with warnings. By default the interpreter skips these commands and marks the recovered image as provisional with source-located warnings. Set the interpreter option `skipUnknownCommands: false` to require complete interpretation. Malformed recognised commands remain errors.

Use `allowLegacySyntax: false` to require current syntax. For macro expressions the current grammar permits a unary sign at the start of an expression or a parenthesised subexpression. Primitive-zero comments occupy one line. Comma-separated primitive expressions can be folded across lines.

## Runtime and dependency rules

- Pure TypeScript/JavaScript, ESM and type declarations, `exports` map, `sideEffects: false` where demonstrably true.
- Runs in Node and evergreen browsers without `window`, `document`, `fs`, `Buffer` or Next.js imports in the shared parser runtime.
- No dependency on `apps/`, `packages/geometry`, `packages/renderer`, `exporter-svg`, `exporter-dxf`, or a browser file picker.
- No global mutable parser state; safe to parse multiple files independently and concurrently.
- No network calls, telemetry, runtime file I/O or automatic file persistence.
- Source may be string or `Uint8Array`. Import adapters convert `File`/`Blob`/ZIP entries into parser input.
- Keep adopted third-party parser dependencies behind the package boundary; record licence, feature coverage and external distribution suitability.
- Maintain a changelog and SemVer policy; incompatible command/AST changes require a documented version boundary after the first stable release.

## Docs and examples

- The [package README](../packages/gerber-parser/README.md) covers the public API, installation, examples, supported syntax, error handling and limits.
- The [standalone TypeScript and Node example](../examples/parser-consumer/README.md) imports the public package and prints typed commands and diagnostics.
- Generated `.d.ts` declarations included in a `pnpm pack` tarball; verify `exports` resolves in Node ESM and an independent consumer project.
- Keep tests on parser commands and spans separately from interpreter/geometry expectations. Multiple Gerber sources are parsed by independent parser calls, never merged into a single parse stream.

## Required checks

Run `pnpm test:parser-package` when changing the package boundary.

1. Unit tests: valid/invalid syntax, source spans, comments, coordinate lexemes, extended parameter blocks, aperture macros, diagnostics and complete-input consumption.
2. Statelessness: parse A, B, A and verify identical results for both A runs; parallel calls yield isolated results.
3. Portability: standalone consumer installation from `pnpm pack`, Node ESM import, browser/Vite bundling with no accidental Node-only dependency.
4. Package architecture: dependency-boundary test rejects imports from `apps/`, `gerber-interpreter`, `geometry` or exporters.
5. Determinism: identical input/options result in equivalent AST and diagnostics; no hidden global state.
6. Error robustness: malformed inputs and fuzzed command streams return structured diagnostics, not uncaught hangs or silently accepted truncation.
7. Version/export surface: public imports use package exports only, type declarations compile under `strict`, published files exclude proprietary fixtures/secrets.

## Independent fixtures

For syntax expectations, create separate tables of raw input → expected typed commands, spans and diagnostics derived from Ucamco grammar/spec, reviewed independently of parser code. Do not use parser output as the golden AST. Keep fixture approval process under `docs/REFERENCE_FIXTURES.md`.

## M06 public AST compatibility

Version 0.2.0 keeps raw bodies/spans and adds required discriminated fields for AB/SR/LM/LR/LS/TF/TA/TO/TD. Reader code using code/body remains valid; constructors of advanced parameter objects must supply the new fields. AM expressions remain lossless and accept specification whitespace/newlines; evaluation and primitive semantics stay in the interpreter. Package Node ESM/declarations/browser bundle remain standalone with no converter dependencies.

M08 legacy follow-up: parser0.3.0 adds portable historical image/control AST, explicit decimal/no-suppression lexemes and a default compatibility policy with modern-only option. Typed recognition is separate from geometry. Packed installation, Node ESM, declarations and isolated browser bundle checks pass.

2026-10-12 compatibility follow-up: default legacy mode accepts uniquely named X/Y/I/J words in any order between leading G controls and a final D operation, preserving raw source/spans/numeric lexemes and issuing FIELD_ORDER warnings. Modern-only mode keeps canonical ordering; duplicates, misplaced controls/operations and invalid offset use remain errors. The independent syntax table and gerbv canonical/permuted F001/F008 equality evidence are hash-registered under tests/fixtures/syntax. Geometry remains outside the parser. Packed offline Node/strict declarations/isolated browser consumer checks explicitly exercise this new policy; no converter dependencies were added.
