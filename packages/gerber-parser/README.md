# Gerber parser

Portable, dependency-free syntax parser. Import `parseGerber` from `@gerber-studio/gerber-parser`; it accepts an ASCII string or Uint8Array and returns readonly commands, diagnostics and source information. Coordinate lexemes stay unscaled; interpretation belongs to the separate interpreter.

M01 recognises FS, MO, AD, LP, comments, coordinate operations and M02. Unknown commands are retained; strict mode (default) reports errors, while `{ strict: false }` reports warnings. Unsupported commands always prevent conversion in the interpreter. Source spans use zero-based UTF-16 offsets, one-based lines/columns and exclusive ends.

Build with `pnpm --filter @gerber-studio/gerber-parser build`. ESM and declarations ship through the public export map. `pnpm test:parser-package` packs and installs in an isolated offline consumer, checks strict declarations and Node ESM, and bundles for browsers. No Node/DOM/React/geometry runtime dependencies. Version 0.0.x is provisional; incompatible stable API changes will require a SemVer major version.
