import { exportSvgLayers } from '@gerber-studio/exporter-svg';
import type { GeometryDocument } from '@gerber-studio/geometry';
import { validateDocument } from '@gerber-studio/project/project/geometry-admission';
import { SaxesParser } from 'saxes';
import { importLimits } from '../import/config';
import type { DxfPattern } from './dxf';
import initialise, {
  check_svg_export,
  normalise_svg,
  set_svg_fonts,
  svg_fonts_loaded,
} from './generated-svg-wasm/gerber_studio_svg_wasm.js';
import { combineArtwork } from './replacement';
import { resolveNormalisedSvg } from './svg';

export interface ImportedSvgLayer {
  readonly geometry: GeometryDocument;
  readonly displayName: string;
  readonly colour: string;
  readonly opacity: number;
}

export type ImportedSvg = DxfPattern & { readonly svgLayers?: readonly ImportedSvgLayer[] };

interface Element {
  readonly name: string;
  readonly attributes: Record<string, string>;
  readonly children: Element[];
  text: string;
}

function document(source: string): Element {
  const parser = new SaxesParser({ xmlns: false });
  const stack: Element[] = [];
  let root: Element | undefined;
  parser.on('opentag', ({ name, attributes }) => {
    const element: Element = { name, attributes, children: [], text: '' };
    const parent = stack.at(-1);
    if (parent) parent.children.push(element);
    else root = element;
    stack.push(element);
  });
  parser.on('closetag', () => stack.pop());
  for (const event of ['text', 'cdata'] as const)
    parser.on(event, (text) => {
      const element = stack.at(-1);
      if (element) element.text += text;
    });
  parser.write(source).close();
  if (!root) throw new Error('SVG is missing a root element.');
  return root;
}

function sameElement(a: Element, b: Element): boolean {
  return (
    a.name === b.name &&
    (a.children.length ? a.text.trim() : a.text) === (b.children.length ? b.text.trim() : b.text) &&
    Object.keys(a.attributes).length === Object.keys(b.attributes).length &&
    Object.entries(a.attributes).every(([key, value]) => b.attributes[key] === value) &&
    a.children.length === b.children.length &&
    b.children.every((child, index) => {
      const original = a.children[index];
      return original !== undefined && sameElement(original, child);
    })
  );
}

// Verify both the physical contour data and that it reproduces what an ordinary SVG viewer draws.
function readBoardSvg(source: string, root: Element) {
  check_svg_export(source);
  const attributes = root.attributes;
  if (attributes['data-gerber-studio-svg'] !== '1')
    throw new Error('Unsupported board SVG version.');
  const mode = attributes['data-mode'];
  if (mode !== 'artwork' && mode !== 'outlines') throw new Error('Invalid board SVG mode.');
  const groups = root.children[0]?.children ?? [];
  if (!groups.length) throw new Error('Invalid board SVG layer count.');
  const layers = groups.map((group) => {
    const metadata = group.children[1];
    if (metadata?.name !== 'metadata' || group.children[0]?.name !== 'title')
      throw new Error('Board SVG layer metadata is missing.');
    return {
      geometry: validateDocument(JSON.parse(metadata.text)),
      displayName: group.children[0].text,
      id: group.attributes['data-source-id'] ?? '',
      colour: group.attributes[mode === 'artwork' ? 'fill' : 'stroke'] ?? '',
      opacity: Number(group.attributes.opacity),
      visible: true,
    };
  });
  const expected = exportSvgLayers(layers, {
    preserveBoard: true,
    mode,
    units: attributes.width?.endsWith('in') ? 'in' : 'mm',
    marginMm: Number(attributes['data-margin-mm']),
    strokeWidthMm: Number(attributes['data-stroke-mm']),
  });
  if (!sameElement(root, document(expected)))
    throw new Error('Board SVG artwork differs from its layer metadata.');
  const geometry = layers[0]?.geometry;
  if (!geometry?.boundsMm) throw new Error('Board SVG contains no material.');
  return { entities: [], units: 'mm' as const, layers: ['Artwork'], geometry, svgLayers: layers };
}

function withSvgError<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

async function loadSvgFonts(): Promise<void> {
  if (svg_fonts_loaded()) return;
  const read = async (url: URL) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Unable to load the bundled SVG font assets.');
    return new Uint8Array(await response.arrayBuffer());
  };
  const fonts = await Promise.all([
    read(new URL('./svg-fonts/DejaVuSans.ttf', import.meta.url)),
    read(new URL('./svg-fonts/DejaVuSans-Bold.ttf', import.meta.url)),
    read(new URL('./svg-fonts/DejaVuSans-Oblique.ttf', import.meta.url)),
    read(new URL('./svg-fonts/DejaVuSans-BoldOblique.ttf', import.meta.url)),
  ]);
  withSvgError(() => set_svg_fonts(...fonts));
}

export async function readSvgWithWasm(source: string, unionLayers = true): Promise<ImportedSvg> {
  await initialise();
  const root = source.includes('data-gerber-studio-svg') ? document(source) : undefined;
  let boardError: string | undefined;
  if (root?.attributes['data-gerber-studio-svg'] !== undefined) {
    let board: ReturnType<typeof readBoardSvg> | undefined;
    try {
      board = withSvgError(() => readBoardSvg(source, root));
    } catch (error) {
      boardError = error instanceof Error ? error.message : String(error);
    }
    if (board) {
      if (board.svgLayers.length > importLimits.files)
        throw new Error('The board SVG layer group exceeds the workspace layer limit.');
      return unionLayers
        ? {
            ...board,
            geometry: combineArtwork(
              board.svgLayers.map(({ geometry }) => ({ geometry, polarity: 'dark' })),
            ),
          }
        : board;
    }
  }
  if (/<(?:[^<>\s/:]+:)?text(?=[\s/>])/.test(source)) await loadSvgFonts();
  const result = withSvgError(() => resolveNormalisedSvg(JSON.parse(normalise_svg(source))));
  if (!boardError) return result;
  return {
    ...result,
    diagnostics: [
      {
        severity: 'warning',
        code: 'SVG_BOARD_METADATA_IGNORED',
        message: `${boardError} Imported visible fills and strokes as ordinary SVG using the SVG viewport origin. Original board placement and layer information were discarded.`,
      },
      ...(result.diagnostics ?? []),
    ],
  };
}

export async function validateSvgExport(source: string): Promise<void> {
  if (new TextEncoder().encode(source).length > importLimits.svgBytes)
    throw new Error(`SVG exceeds the ${importLimits.svgBytes}-byte artwork interchange limit.`);
  await initialise();
  withSvgError(() => {
    const root = document(source);
    if (root.attributes['data-gerber-studio-svg'] !== undefined) {
      const board = readBoardSvg(source, root);
      if (board.svgLayers.length > importLimits.files)
        throw new Error('The board SVG layer group exceeds the workspace layer limit.');
    } else check_svg_export(source);
  });
}
