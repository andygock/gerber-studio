# Independent parser consumer

`index.ts` imports only the public parser package. Run `pnpm test:parser-package` from the workspace to build, pack, install into an isolated temporary project with pnpm (offline), compile strict TypeScript, execute Node ESM and bundle for browsers. This checks source spans, unknown preservation and state isolation. No browser automation is used.
