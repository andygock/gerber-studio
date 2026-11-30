import type { toolTabIds } from './tool-context';

// Keep the dock glyphs on the same 20-unit grid and stroke weight as the drawing controls.
const outlines: Record<(typeof toolTabIds)[number], string> = {
  stencil:
    'M2.5 3.5H17.5V16.5H2.5ZM5.5 6.5H8.5V9.5H5.5ZM11.5 6.5H14.5V9.5H11.5ZM5.5 12.5H14.5V14H5.5Z',
  properties: 'M3 3H17V17H3ZM6 7H8M10 7H14M6 10H8M10 10H14M6 13H8M10 13H14',
  comparison: 'M8 4H3V16H8M12 4H17V16H12M10 2V18',
  dcodes: 'M3 4H7C14 4 14 16 7 16H3ZM14 6H17M14 10H17M14 14H17',
  matching: 'M2 7V3H7M13 3H18V7M18 13V17H13M7 17H2V13M5 8H8V12H5ZM12 8H15V12H12Z',
  library: 'M3 5V17H7V5ZM7 3V17H11V3ZM11 6L15 5L18 16L14 17Z',
  centroids: 'M4 2V8M1 5H7M12 9V15M9 12H15M12 12L18 6M14 6H18V10',
  replacement: 'M2 7H7V12H2ZM13 7H18V12H13ZM3 5L5 3H15M13 1L15 3L13 5M17 14L15 16H5M7 14L5 16L7 18',
  inspect:
    'M13.5 8A5.5 5.5 0 1 1 2.5 8A5.5 5.5 0 1 1 13.5 8ZM12 12L17.5 17.5M5.5 8H10.5M8 5.5V10.5',
};

// The tab supplies the accessible name and tooltip.
export function ToolGlyph({ tool }: { tool: (typeof toolTabIds)[number] }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={outlines[tool]} />
    </svg>
  );
}
