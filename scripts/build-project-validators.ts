import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import Ajv from 'ajv';
import standaloneCode from 'ajv/dist/standalone/index.js';

const source = new URL('../packages/project/src/generated/', import.meta.url);
const output = new URL('../packages/project/dist/generated/', import.meta.url);
mkdirSync(source, { recursive: true });
mkdirSync(output, { recursive: true });
copyFileSync(new URL('../gerber.config.ts', import.meta.url), new URL('gerber-config.ts', source));
const { projectSchemas } = await import('../packages/project/src/project/schema');

// Bundle ordinary functions for both the UI and workers so project admission works under a strict CSP.
const ajv = new Ajv({ strict: false, inlineRefs: false, code: { source: true } });
const exportsByName: Record<string, string> = {};
for (const [name, schema] of Object.entries(projectSchemas)) {
  ajv.addSchema(schema, name);
  exportsByName[name] = name;
}

writeFileSync(new URL('validators.cjs', output), standaloneCode(ajv, exportsByName));
writeFileSync(
  new URL('validators.d.cts', source),
  [
    "import type { ValidateFunction } from 'ajv';",
    ...Object.keys(projectSchemas).map((name) => `export const ${name}: ValidateFunction;`),
    '',
  ].join('\n'),
);
