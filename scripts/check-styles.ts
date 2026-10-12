import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// This is a deliberately small source/config policy scan for prohibited styling systems, not a CSS parser;
// keep its exclusions aligned with the repository's CSS Modules and globals.css rules.
export function checkStyles(root: string): string[] {
  const failures: string[] = [];
  function visit(directory: string) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (['node_modules', '.git', '.next', 'dist', 'artifacts', '.venv'].includes(entry.name))
        continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
        continue;
      }
      if (/tailwind\.config\./i.test(entry.name)) failures.push(path);
      if (!/\.(css|tsx|jsx)$/.test(entry.name) && entry.name !== 'package.json') continue;
      const content = readFileSync(path, 'utf8');
      if (entry.name === 'package.json') {
        const pkg = JSON.parse(content) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        if (
          Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((name) =>
            /tailwind|unocss|@emotion|styled-components|@pandacss/.test(name),
          )
        )
          failures.push(path);
      }
      if (entry.name.endsWith('.css') && /@(tailwind|apply)\b/.test(content)) failures.push(path);
      if (
        entry.name.endsWith('.css') &&
        !entry.name.endsWith('.module.css') &&
        entry.name !== 'globals.css'
      )
        failures.push(path);
      if (
        /\.(tsx|jsx)$/.test(entry.name) &&
        /styled\.|css`|className=["'][^"']*(?:text-|bg-|flex-|p-\d)/.test(content)
      )
        failures.push(path);
      if (entry.name === 'globals.css' && /^\s*\.[\w-]+\s*[{,:]/m.test(content))
        failures.push(path);
    }
  }
  visit(root);
  return failures;
}

if (process.argv[1]?.endsWith('check-styles.ts')) {
  const failures = checkStyles(process.cwd());
  if (failures.length) {
    console.error('Style policy violations:', failures);
    process.exitCode = 1;
  } else console.log('PASS: CSS Modules and shared tokens; no prohibited styling frameworks.');
}
