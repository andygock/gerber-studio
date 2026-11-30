import { DEFAULT_PDF_OUTLINE_WIDTH_MM } from '@gerber-studio/exporter-pdf/outline';
import { defaultMapPdfArrowheads, type MapPdfArrowheads } from '../pick-and-place/map-pdf-options';
import type { ProjectSettings } from '../project/codec';
import { defaultGrid, type GridOptions } from '../viewer/grid';
import {
  defaultNavigation,
  type NavigationSettings,
  normaliseNavigation,
} from '../viewer/navigation';
import { type SnapMode, snapModes } from '../viewer/snap-geometry';

// Browser preferences contain scalar UI/default choices only; never artwork, filenames or file handles.
export const preferenceKey = 'gerber-studio.preferences.v1';
export const defaultExportSettings: ProjectSettings = {
  svgMode: 'artwork',
  svgUnits: 'mm',
  dxfMode: 'outlines',
  dxfUnits: 'mm',
  batchFormat: 'svg',
  arrangement: 'individual',
  pdf: {
    mode: 'outlines',
    pageSize: 'artwork',
    orientation: 'portrait',
    scale: 'actual',
    marginMm: 0,
    strokeWidthMm: DEFAULT_PDF_OUTLINE_WIDTH_MM,
  },
};
export interface Preferences {
  navigation: NavigationSettings;
  layerSplit: number;
  dcodeSplit: number;
  showOrigin: boolean;
  tipsEnabled: boolean;
  grid: GridOptions;
  crosshair: boolean;
  snapping: boolean;
  // Only geometric modes persist; procedural overrides are one-point session state.
  snapModes: readonly SnapMode[];
  leftWidth: number;
  rightWidth: number;
  matchingTolerance: number;
  exports: ProjectSettings;
  mapPdfArrowheads: MapPdfArrowheads;
}
export const defaultPreferences: Preferences = {
  navigation: defaultNavigation,
  layerSplit: 0.55,
  dcodeSplit: 0.55,
  showOrigin: true,
  tipsEnabled: true,
  grid: defaultGrid,
  crosshair: true,
  snapping: true,
  snapModes: ['geometric-center', 'center', 'endpoint', 'nearest'],
  leftWidth: 280,
  rightWidth: 280,
  matchingTolerance: 0.02,
  exports: defaultExportSettings,
  mapPdfArrowheads: defaultMapPdfArrowheads,
};
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const choice = <T extends string>(value: unknown, choices: readonly T[], fallback: T): T =>
  choices.includes(value as T) ? (value as T) : fallback;
const number = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : fallback;
// Admit known fields individually: one corrupt choice does not discard the rest, and unknown/prototype
// fields never enter application state. The same normaliser guards stored and UI-originated updates.
export function normalisePreferences(value: unknown): Preferences {
  const input = object(value),
    exports = object(input.exports),
    pdf = object(exports.pdf),
    defaults = defaultExportSettings;
  const grid = object(input.grid);
  const mapPdfArrowheads = object(input.mapPdfArrowheads);
  return {
    navigation: normaliseNavigation(input.navigation),
    layerSplit: number(input.layerSplit, 0.25, 0.75, 0.55),
    dcodeSplit: number(input.dcodeSplit, 0.25, 0.75, 0.55),
    showOrigin: typeof input.showOrigin === 'boolean' ? input.showOrigin : true,
    tipsEnabled: typeof input.tipsEnabled === 'boolean' ? input.tipsEnabled : true,
    grid: {
      enabled: typeof grid.enabled === 'boolean' ? grid.enabled : false,
      units: choice(grid.units, ['mm', 'in'], 'mm'),
      spacingMm: number(grid.spacingMm, 0.000001, 1000000, 1),
      majorEvery:
        typeof grid.majorEvery === 'number' && Number.isInteger(grid.majorEvery)
          ? number(grid.majorEvery, 2, 100, 5)
          : 5,
      style: choice(grid.style, ['lines', 'dots'], 'lines'),
      colour:
        typeof grid.colour === 'string' && /^#[a-f0-9]{6}$/i.test(grid.colour)
          ? grid.colour
          : defaultGrid.colour,
    },
    crosshair: typeof input.crosshair === 'boolean' ? input.crosshair : true,
    snapping: typeof input.snapping === 'boolean' ? input.snapping : true,
    snapModes: Array.isArray(input.snapModes)
      ? [
          ...new Set(
            input.snapModes.filter((mode): mode is (typeof snapModes)[number] =>
              snapModes.includes(mode as (typeof snapModes)[number]),
            ),
          ),
        ]
      : defaultPreferences.snapModes,
    leftWidth: number(input.leftWidth, 240, 480, 280),
    rightWidth: number(input.rightWidth, 240, 480, 280),
    matchingTolerance: number(
      input.matchingTolerance,
      0.000003,
      1,
      defaultPreferences.matchingTolerance,
    ),
    mapPdfArrowheads: {
      visible:
        typeof mapPdfArrowheads.visible === 'boolean'
          ? mapPdfArrowheads.visible
          : defaultMapPdfArrowheads.visible,
      sizePercent: number(
        mapPdfArrowheads.sizePercent,
        1,
        100,
        defaultMapPdfArrowheads.sizePercent,
      ),
    },
    exports: {
      svgMode: choice(exports.svgMode, ['artwork', 'outlines'], defaults.svgMode),
      svgUnits: choice(exports.svgUnits, ['mm', 'in'], defaults.svgUnits),
      dxfMode: choice(exports.dxfMode, ['filled', 'outlines'], defaults.dxfMode),
      dxfUnits: choice(exports.dxfUnits, ['mm', 'in'], defaults.dxfUnits),
      batchFormat: choice(exports.batchFormat, ['svg', 'dxf', 'pdf', 'gbr'], defaults.batchFormat),
      arrangement: choice(exports.arrangement, ['individual', 'grouped'], defaults.arrangement),
      pdf: {
        mode: choice(pdf.mode, ['artwork', 'outlines'], defaults.pdf.mode),
        pageSize: choice(pdf.pageSize, ['artwork', 'a4', 'a3'], defaults.pdf.pageSize),
        orientation: choice(pdf.orientation, ['portrait', 'landscape'], defaults.pdf.orientation),
        scale:
          pdf.pageSize === 'artwork'
            ? 'actual'
            : choice(pdf.scale, ['actual', 'fit'], defaults.pdf.scale),
        marginMm: number(pdf.marginMm, 0, 1000000, defaults.pdf.marginMm),
        strokeWidthMm: number(pdf.strokeWidthMm, 0.000001, 1000, defaults.pdf.strokeWidthMm),
      },
    },
  };
}
export function readPreferences(storage: Pick<Storage, 'getItem'>): Preferences {
  const raw = storage.getItem(preferenceKey);
  if (!raw || raw.length > 16384) return defaultPreferences;
  try {
    const saved = object(JSON.parse(raw));
    return saved.version === 1 ? normalisePreferences(saved.preferences) : defaultPreferences;
  } catch {
    return defaultPreferences;
  }
}
