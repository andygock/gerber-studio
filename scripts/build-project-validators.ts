import { mkdirSync, writeFileSync } from 'node:fs';
import Ajv from 'ajv';
import standaloneCode from 'ajv/dist/standalone/index.js';
import { projectSchemas } from '../apps/web/project/schema';

// Bundle ordinary functions for both the UI and workers so project admission works under a strict CSP.
const ajv = new Ajv({ strict: false, inlineRefs: false, code: { source: true } });
const exportsByName: Record<string, string> = {};
for (const [name, schema] of Object.entries(projectSchemas)) {
  ajv.addSchema(schema, name);
  exportsByName[name] = name;
}

const directory = new URL('../apps/web/project/dist/', import.meta.url);
mkdirSync(directory, { recursive: true });
writeFileSync(new URL('validators.cjs', directory), standaloneCode(ajv, exportsByName));
writeFileSync(
  new URL('validators.d.cts', directory),
  [
    "import type { ValidateFunction } from 'ajv';",
    ...Object.keys(projectSchemas).map((name) => `export const ${name}: ValidateFunction;`),
    '',
  ].join('\n'),
);
