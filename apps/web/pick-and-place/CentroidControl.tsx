import type { ButtonHTMLAttributes } from 'react';
import { Tooltip } from '../ui/Tooltip';
import styles from './CentroidPanel.module.css';
import type { CentroidSideFilter } from './model';

// Use the same 20-unit grid and stroke weight as the viewer dock icons.
const outlines = {
  fit: 'M2 7V2H7M13 2H18V7M18 13V18H13M7 18H2V13M7 10H13M10 7V13',
  remove: 'M3 5H17M7 5V2H13V5M5 5L6 18H14L15 5M8.5 8V15M11.5 8V15',
  centroids: 'M10 2V6M10 14V18M2 10H6M14 10H18M10 8A2 2 0 1 1 10 12A2 2 0 1 1 10 8Z',
  arrows: 'M5.4 14.6L16 4M10 4H16V10M2 16A2 2 0 1 0 6 16A2 2 0 1 0 2 16Z',
  designators: 'M3 16L7.5 4L12 16M4.5 12H10.5M14 8L16 6V16',
  map: 'M2 4H8M2 7H7L12 13M12 13H9M12 13V10M15 4H18V16H13',
  both: 'M2 6H18V14H2ZM5 3H15M5 17H15',
  top: 'M2 6H18V14H2ZM5 3H15',
  bottom: 'M2 6H18V14H2ZM5 17H15',
  selectAll: 'M2 10L6 14L15 5M8.5 13L10 14.5L18 6.5',
  clear: 'M5 5L15 15M15 5L5 15',
  multiple: 'M7 2H18V13H15M2 7H13V18H2ZM5 12L7 14L10.5 10',
  autoZoom: 'M7 2A5 5 0 1 1 7 12A5 5 0 1 1 7 2ZM10.5 10.5L17 17M4.5 7H9.5M7 4.5V9.5',
  flash: 'M11 2L4 11H9L8 18L16 8H11Z',
  clearSelection: 'M2 7V2H7M13 2H18V7M18 13V18H13M7 18H2V13M7 7L13 13M13 7L7 13',
  clearObjects: 'M3 3H10V10H3ZM5 12V15H8M12 12L18 18M18 12L12 18',
  pads: 'M2 2H7V7H2ZM13 13H18V18H13ZM10 5A5 5 0 1 1 10 15A5 5 0 1 1 10 5Z',
  move: 'M10 2V18M2 10H18M7 5L10 2L13 5M7 15L10 18L13 15M5 7L2 10L5 13M15 7L18 10L15 13',
  mirror: 'M10 2V18M7 5L2 15H7ZM13 5L18 15H13Z',
  flipHorizontal: 'M2 10H18M6 6L2 10L6 14M14 6L18 10L14 14M10 2V6M10 14V18',
  flipVertical: 'M10 2V18M6 6L10 2L14 6M6 14L10 18L14 14M2 10H6M14 10H18',
  rotate: 'M4 8A6 6 0 1 1 4 12M4 3V8H9M10 9V11M9 10H11',
};

function CentroidGlyph({ icon }: { icon: keyof typeof outlines }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={outlines[icon]} />
    </svg>
  );
}

// The accessible name is stable for toggle buttons so their pressed state can be announced.
export function CentroidIconButton({
  icon,
  label,
  description = label,
  type = 'button',
  ...props
}: Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-pressed' | 'disabled' | 'onClick' | 'type'
> & {
  icon: keyof typeof outlines;
  label: string;
  description?: string;
}) {
  return (
    <Tooltip description={description}>
      <button {...props} type={type} className={styles.iconControl} aria-label={label}>
        <CentroidGlyph icon={icon} />
      </button>
    </Tooltip>
  );
}

const sideLabels = { both: 'Both sides', top: 'Top', bottom: 'Bottom' } as const;

type CentroidSideOptionProps = {
  side: CentroidSideFilter;
  name: string;
  checked: boolean;
  onChange: () => void;
};

function CentroidSideRadio({
  side,
  ...props
}: CentroidSideOptionProps & { 'aria-describedby'?: string }) {
  // Pass the shared tooltip's description to the native radio to keep its keyboard behaviour.
  return (
    <label className={styles.iconControl}>
      <input {...props} type="radio" value={side} aria-label={sideLabels[side]} />
      <CentroidGlyph icon={side} />
    </label>
  );
}

export function CentroidSideOption(props: CentroidSideOptionProps) {
  return (
    <Tooltip description={sideLabels[props.side]}>
      <CentroidSideRadio {...props} />
    </Tooltip>
  );
}
