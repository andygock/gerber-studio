import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import {
  isDirectionalShape,
  isRadiusInvertedHomePlateShape,
  radiusInvertedHomePlateShape,
  radiusInvertedHomePlateThreeArcShape,
} from '../artwork/stencil-directional';
import type { ShapeEdit } from '../artwork/stencil-shapes';
import { Tooltip } from '../ui/Tooltip';
import styles from './StencilShapePicker.module.css';

type Shape = ShapeEdit['shape'];

// Schematic outlines use the tool dock's 20-unit grid. Directional features face right
// so the nose, shoulders and recess can be compared at the same scale.
const shapes = {
  rectangle: ['Rectangle', 'M2 4H18V16H2Z'],
  circle: ['Circle', 'M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10Z'],
  rounded: ['Rounded rectangle', 'M5 4H15Q18 4 18 7V13Q18 16 15 16H5Q2 16 2 13V7Q2 4 5 4Z'],
  obround: ['Obround', 'M7 5H13A5 5 0 0 1 13 15H7A5 5 0 0 1 7 5Z'],
  // Library outlines depend on the chosen entry. Use an example aperture for the category.
  library: ['Custom library shape', 'M2 8H7V3H13V8H18V12H13V17H7V12H2Z'],
  home: ['Home plate · truncated nose', 'M2 4H13L18 7V13L13 16H2Z'],
  crown: ['Crown · full triangular notch', 'M2 4H18L11 10L18 16H2Z'],
  v: ['V homebase · notch with shoulders', 'M2 4H18V7L11 10L18 13V16H2Z'],
  u: ['U · rectangular notch', 'M2 4H18V7H11V13H18V16H2Z'],
  [radiusInvertedHomePlateShape]: [
    'Radius Inverted Home Plate - 4 arcs',
    'M2 3H16A2 2 0 0 1 16 7H14A3 3 0 0 0 11 10A3 3 0 0 0 14 13H16A2 2 0 0 1 16 17H2Z',
  ],
  [radiusInvertedHomePlateThreeArcShape]: [
    'Radius Inverted Home Plate - 3 arcs',
    'M2 3H16A2 2 0 0 1 17 7L14 8A2.2 2.2 0 0 0 14 12L17 13A2 2 0 0 1 16 17H2Z',
  ],
} satisfies Record<Shape, readonly [label: string, outline: string]>;

export const stencilShapeLabel = (shape: Shape) => shapes[shape][0];

const entries = Object.keys(shapes) as Shape[];

function ShapeGlyph({ shape }: { shape: Shape }) {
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
      strokeLinejoin="round"
    >
      <path d={shapes[shape][1]} />
    </svg>
  );
}

export function StencilShapePicker({
  shape,
  pairUnavailable,
  rectangleUnavailable,
  onShape,
}: {
  shape: Shape;
  pairUnavailable: string;
  rectangleUnavailable: string;
  onShape: (shape: Shape) => void;
}) {
  const id = useId();
  const [active, setActive] = useState<Shape | null>(null);
  const optionRef = useRef<HTMLDivElement>(null);
  const search = useRef({ text: '', time: 0 });
  // The canvas selection can invalidate an option while the picker is open.
  // Use the same live reason for selection, the disabled state and its explanation.
  const unavailableReason = (entry: Shape) => {
    if (isRadiusInvertedHomePlateShape(entry)) return pairUnavailable || rectangleUnavailable;
    return isDirectionalShape(entry) ? pairUnavailable : '';
  };
  const open = active !== null;

  useEffect(() => {
    if (active) optionRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  function close() {
    search.current.text = '';
    setActive(null);
  }

  function select(entry: Shape) {
    if (unavailableReason(entry)) return;
    close();
    if (entry !== shape) onShape(entry);
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    const { key } = event;
    const index = active ? entries.indexOf(active) : 0;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const next = Math.max(
        0,
        Math.min(entries.length - 1, index + (key === 'ArrowDown' ? 1 : -1)),
      );
      setActive(open ? (entries[next] ?? null) : shape);
    } else if (open && (key === 'Home' || key === 'End')) {
      setActive(entries.at(key === 'Home' ? 0 : -1) ?? null);
    } else if (key === 'Enter' || key === ' ') {
      if (!open) setActive(shape);
      else if (active) select(active);
    } else if (open && key === 'Escape') {
      close();
    } else if (key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      // Start a fresh prefix after a pause and cycle when the same initial is pressed again.
      const letter = key.toLowerCase();
      const previous = event.timeStamp - search.current.time < 700 ? search.current.text : '';
      const text = previous === letter ? letter : previous + letter;
      search.current = { text, time: event.timeStamp };
      const start = text.length === 1 ? (open ? index : entries.indexOf(shape)) + 1 : index;
      const ordered = [...entries.slice(start), ...entries.slice(0, start)];
      const match = ordered.find((entry) => shapes[entry][0].toLowerCase().startsWith(text));
      if (match) setActive(match);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div className={styles.picker}>
      <label htmlFor={id}>Shape</label>
      <button
        id={id}
        type="button"
        role="combobox"
        className={styles.trigger}
        aria-label="Aperture shape"
        aria-describedby={`${id}-value`}
        aria-expanded={open}
        aria-controls={`${id}-options`}
        aria-activedescendant={open && active ? `${id}-${active}` : undefined}
        onClick={(event) => {
          if (open) close();
          else {
            event.currentTarget.focus();
            setActive(shape);
          }
        }}
        onKeyDown={handleKey}
        onBlur={close}
      >
        <ShapeGlyph shape={shape} />
        <span id={`${id}-value`}>{shapes[shape][0]}</span>
      </button>
      <div
        id={`${id}-options`}
        className={styles.options}
        role="listbox"
        aria-label="Shapes"
        hidden={!open}
      >
        {entries.map((entry) => {
          const reason = unavailableReason(entry);
          const option = (
            // biome-ignore lint/a11y/useFocusableInteractive: The combobox retains focus and identifies this option with aria-activedescendant.
            // biome-ignore lint/a11y/useKeyWithClickEvents: Enter and Space are handled on the focused combobox.
            <div
              id={`${id}-${entry}`}
              ref={active === entry ? optionRef : undefined}
              role="option"
              aria-selected={entry === shape}
              aria-disabled={!!reason}
              data-active={active === entry}
              // Keep focus on the combobox when a pointer selects an option.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(entry)}
            >
              <ShapeGlyph shape={entry} />
              <span>
                {shapes[entry][0]}
                {/* Keep the keyboard reason in the scrolled row. The tooltip supplies its accessible description. */}
                {active === entry && reason && (
                  <small className={styles.unavailableReason} aria-hidden="true">
                    {reason}
                  </small>
                )}
              </span>
            </div>
          );
          return (
            <Tooltip key={entry} asChild description={open && reason ? reason : undefined}>
              {option}
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}
