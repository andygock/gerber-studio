# Gerber parser contracts

M00 exports typed contracts and `parserImplementationStatus`; it does **not** export a working `parseGerber`. Basic parsing is M01, full packaging/consumer acceptance is M02. No runtime dependencies, Node APIs, DOM types or converter imports.

```ts
import type { GerberParser, GerberSource } from '@gerber-studio/gerber-parser';
const source: GerberSource = '%FSLAX24Y24*%\n%MOMM*%\nM02*';
// Supply an actual GerberParser implementation once M01 is delivered.
```

Numeric coordinates, aperture modifiers and macro expressions retain source lexemes. Each extended command has its own span and the containing `%...%` block span; a macro owns its full body and spanned statements. FS/MO/AD/LP/AM have exact discriminated fields; advanced parameter bodies remain raw until M06. Unknown commands retain raw text and unknown geometry impact.

Source spans use zero-based UTF-16 offsets, one-based lines/columns and exclusive ends. Byte input will accept ASCII only (including CR/LF/tab), with explicit errors for non-ASCII bytes; string offsets remain UTF-16 indices. No silent replacement decoding. These are planned runtime policies to verify in M01/M02.

Build with `pnpm --filter @gerber-studio/gerber-parser build`. ESM and declarations are packaged under the public export map. Node/browser packed-package tests remain NOT_IMPLEMENTED. The 0.0.x contract is provisional; a stable release will use SemVer and document incompatible AST changes.
