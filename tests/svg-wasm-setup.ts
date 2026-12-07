import { readFileSync } from 'node:fs';
import { URL as FileUrl } from 'node:url';
import { initSync } from '../apps/web/artwork/generated-svg-wasm/gerber_studio_svg_wasm.js';

export function initialiseSvgWasm(): void {
  initSync({
    module: readFileSync(
      new FileUrl(
        '../apps/web/artwork/generated-svg-wasm/gerber_studio_svg_wasm_bg.wasm',
        import.meta.url,
      ),
    ),
  });
}
