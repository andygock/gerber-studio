# Changelog

## 0.2.0

- Add discriminated fields for AB, SR, loaded transforms and X2/X3 attribute names/fields while retaining raw bodies and spans.
- Permit bounded nested aperture blocks; diagnose illegal repeat nesting, negative steps and parameters inside regions.
- Pre-1.0 AST compatibility boundary: reader code using code/body continues to work; constructors of advanced parameter objects must supply the new typed fields.
- Parser stays syntax-only and independent of geometry, interpreter and exporters.

## 0.1.0 — M01/M02

- Stateless ASCII string/byte parsing with lossless lexemes, complete source spans, typed standard parameters and structured diagnostics.
- Extended block/macro statement parsing, expression syntax validation, FS compatibility formats, all standard AD modifier syntax and G01/G02/G03/I/J recognition.
- Bounded input/command/diagnostic processing and explicit failures for incomplete or unsupported syntax.
- Packed isolated Node ESM/strict TypeScript and browser bundle execution tests; no runtime dependencies.
- Single extended parameters retain the whole block span; grouped parameter commands span their own statement, with the containing block separately recorded.


## 0.0.0 — M00

- Framework-independent public syntax types and package boundary.
- Parser implementation and supported syntax: not yet available.
