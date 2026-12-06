# Gerber parser

Dependency-free Gerber syntax library for Node and browsers. Version 0.3.0 is available from this source repository. Install its pnpm tarball or use the workspace package. No runtime I/O, telemetry, DOM/Node APIs or converter dependencies.

```ts
import { parseGerber } from '@gerber-studio/gerber-parser';
const result = parseGerber('%FSLAX26Y26*%%MOMM*%M02*');
for (const diagnostic of result.diagnostics) console.log(diagnostic.code);
```

`parseGerber(source, options?)` accepts a string or UTF-8 Uint8Array. It returns readonly typed commands, diagnostics and source information. It has no mutable cross-call state. Coordinates, aperture modifiers and macro expressions preserve original lexemes; units/modal interpretation and geometry belong to a separate interpreter. Invalid byte encoding is diagnosed without replacement decoding.

## Syntax scope

FS/MO/AD/LP, comments, D01/D02/D03/aperture selection, G01/G02/G03/G36/G37/G74/G75 and X/Y/I/J integer lexemes are recognised. Standard C/R/O/P modifier syntax is validated. Macro names, comments, assignments and primitive expression lists retain spans; expression syntax is validated without evaluation. Primitive signatures/exposure and geometry semantics belong to the interpreter. AB/SR/LM/LR/LS/TF/TA/TO/TD retain raw bodies plus typed fields with bounded block validation. Recognising a command does not imply support by the converter.

The current 2026.05 format is leading-zero absolute with six decimal places. Other widths (including zero decimal places), trailing suppression and incremental notation are compatibility inputs and emit `LEGACY_FORMAT` warnings. Combined G/coordinate/D commands and modal omitted D/axis fields are retained. Unknown/legacy commands outside this documented subset remain unknown. No full official-corpus compliance is claimed.

## Spans and diagnostics

Spans use zero-based UTF-16 offsets, one-based lines/columns and exclusive ends. CR, LF and CRLF advance lines, with CRLF counted once; byte offsets agree for accepted ASCII. `source.slice(startOffset, endOffset) === command.raw`. A single extended parameter spans its whole block. In a grouped extended block each parameter spans its own terminated statement; `blockSpan` identifies the containing block. AM owns the full block plus individually spanned statements. Unknown commands retain their raw source and unknown geometry impact.

Strict mode defaults to true. Unknown commands produce `UNKNOWN_COMMAND` or `UNSUPPORTED_G_CODE` errors. With `{ strict: false }`, unimplemented commands produce warnings and malformed known syntax remains an error. The separate interpreter can skip unimplemented commands and produce a provisional image with warnings. Stable error codes include `INVALID_ENCODING`, `UNTERMINATED_COMMAND`, `MISSING_EOF`, `AFTER_EOF`, `INVALID_PARAMETER`, `INVALID_APERTURE`, `INVALID_MACRO`, `INVALID_EXPRESSION`, `INVALID_OPERATION`, `INVALID_REGION`, `UNCLOSED_BLOCK`, `FIELD_ORDER`, `DUPLICATE_FIELD`, `INVALID_D_CODE`, `UNSUPPORTED_G_CODE`, `INVALID_ARC_OFFSETS`, `INVALID_SELECTION` and `RESOURCE_LIMIT`.

## Limits and packaging

Options `maxSourceLength`, `maxCommands` and `maxDiagnostics` default to 16,000,000 characters/bytes, 250,000 commands (also bounding statements within an AM block), and 1,000 diagnostics. Limits must be positive safe integers; invalid options throw RangeError. Malformed source returns diagnostics. Expression nesting is bounded at 64. Truncation always produces an error; no incomplete successful parse is returned. Readonly contracts are TypeScript constraints; consumers should not mutate parser results.

Build with `pnpm --filter @gerber-studio/gerber-parser build`; ESM and strict declarations are shipped through the public export map. `pnpm test:parser-package` packs, installs offline in a separate temporary project, compiles declarations, executes Node ESM, bundles for browsers and runs that bundle in a VM without Node/DOM globals. The consumer uses only package imports. No browser automation is required for this portability test. See `examples/parser-consumer`.

The 0.x API remains provisional. Stable releases will follow SemVer; incompatible AST/export changes require a major version after 1.0. The package is distributed under the [MIT licence](LICENSE).

## Advanced typed AST (0.2.0)

AB exposes action and optional aperture ID; SR exposes counts and source-unit decimal step lexemes or null on close. LM exposes mirror, LR/LS expose numeric values, and TF/TA/TO/TD expose name and fields including empty values. Existing raw/body/span values remain available. Nested AB is bounded to 16 levels; SR cannot nest or occur within AB. Expressions remain lossless strings; macro evaluation and geometry belong to the interpreter. This pre-1.0 minor release changes construction types for advanced parameter objects; standalone consumers must compile against its declarations.

## Historical syntax

Version 0.3.0 accepts known legacy/deprecated syntax with diagnostics by default. Set `allowLegacySyntax: false` to reject historical forms. Typed AS/IN/IP/IR/LN/MI/OF/SF parameters, M00/M01 and historical G controls preserve their source. Known ICAS and sequence metadata are named compatibility aliases; arbitrary unknown commands are never silently accepted. Coordinate numbers remain lexemes, including explicit decimals. FS no-suppression is `none`. Parsing does not implement image geometry.

Legacy mode accepts uniquely named X/Y/I/J words in non-canonical order, with `FIELD_ORDER` warnings. G controls must precede coordinates and D operations remain last. Duplicate coordinates and invalid offset or operation combinations stay fatal. `allowLegacySyntax: false` requires canonical G/X/Y/I/J/D ordering. This compatibility rule is independent of `strict`, which controls unknown-command diagnostics.

A standalone `*` before the first command is accepted as an inert compatibility exception with a `LEGACY_SYNTAX` warning and a lossless empty comment AST entry. It is not valid current Gerber syntax (§3.3 requires non-empty words); `allowLegacySyntax: false` rejects it. Empty commands elsewhere and comments missing their terminating `*` remain errors.
