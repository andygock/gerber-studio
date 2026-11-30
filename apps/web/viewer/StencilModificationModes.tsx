import { useRef } from 'react';
import type { ApertureEdit } from '../artwork/stencil-shapes';
import { Tooltip } from '../ui/Tooltip';
import styles from './StencilWorkspace.module.css';

type Mode = ApertureEdit['kind'];

// Use the tool dock's 20-unit grid and stroke weight. Show the opening or its dimensions directly.
const modes = {
  offset: {
    label: 'Edge offset',
    description: 'Move the opening boundary inward or outward by a uniform distance.',
    outline: 'M2.5 3H17.5V17H2.5ZM6 6.5H14V13.5H6Z',
  },
  dimensions: {
    label: 'Retained dimensions',
    description: 'Keep a percentage of the original width and height independently.',
    outline: 'M4 16L16 4M8 6A2 2 0 1 1 4 6A2 2 0 1 1 8 6ZM16 14A2 2 0 1 1 12 14A2 2 0 1 1 16 14Z',
  },
  area: {
    label: 'Area reduction',
    description: 'Reduce the opening area while keeping its proportions.',
    outline: 'M3 3H17V17H3ZM3 12L12 3M4 17L17 4M9 17L17 9',
  },
  grid: {
    label: 'Advanced window panes',
    description:
      'Configure a pane grid with separate horizontal and vertical web widths and margins.',
    outline: 'M2 2H7V7H2ZM11 2H18V7H11ZM2 10H7V18H2ZM11 10H18V18H11Z',
  },
  panes: {
    label: 'Window panes with boundary inset',
    description: 'Split the opening into panes and leave an inset along its boundary.',
    outline:
      'M2 2H18V18H2ZM5 5H8.5V8.5H5ZM11.5 5H15V8.5H11.5ZM5 11.5H8.5V15H5ZM11.5 11.5H15V15H11.5Z',
  },
  target: {
    label: 'Target dimensions',
    description: 'Set the opening to a specific width and height.',
    outline: 'M6 3H17V14H6ZM6 17.5H17M6 16V19M17 16V19M2.5 3V14M1 3H4M1 14H4',
  },
  shape: {
    label: 'Replace shape',
    description: 'Replace the opening with a standard or library shape.',
    outline:
      'M2 6.5H7V12H2ZM9 9.25H12M10.5 7.75L12 9.25L10.5 10.75M18.5 9.25A2.5 2.5 0 1 1 13.5 9.25A2.5 2.5 0 1 1 18.5 9.25Z',
  },
} satisfies Record<Mode, { label: string; description: string; outline: string }>;

export const stencilModificationLabel = (mode: Mode) => modes[mode].label;

export function StencilModificationModes({
  mode,
  onMode,
}: {
  mode: Mode;
  onMode: (mode: Mode) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const entries = Object.entries(modes) as [Mode, (typeof modes)[Mode]][];

  return (
    <div className={styles.modificationModes}>
      <div
        ref={group}
        role="radiogroup"
        aria-label="Aperture modification"
        className={styles.modeGlyphs}
      >
        {entries.map(([kind, { label, description, outline }], index) => (
          <Tooltip key={kind} heading={label} description={description} placementBoundary={group}>
            {/* biome-ignore lint/a11y/useSemanticElements: The glyph button implements radio selection and roving keyboard focus. */}
            <button
              type="button"
              role="radio"
              aria-label={label}
              aria-checked={kind === mode}
              tabIndex={kind === mode ? 0 : -1}
              onClick={() => {
                // The current mode may contain custom parameters or a reviewed preview.
                if (kind !== mode) onMode(kind);
              }}
              onKeyDown={(event) => {
                const previous = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
                if (!previous && event.key !== 'ArrowRight' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                const next = (index + (previous ? -1 : 1) + entries.length) % entries.length;
                const button = group.current?.querySelectorAll('button')[next];
                button?.focus();
                button?.click();
              }}
            >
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
                <path d={outline} />
              </svg>
            </button>
          </Tooltip>
        ))}
      </div>
      <span>{modes[mode].label}</span>
    </div>
  );
}
