import styles from './HighlightLegend.module.css';
import { highlightColours as colours } from './selection-highlight';

// Share the canvas palette and outline conventions so the legend remains an accurate interaction key.
export function HighlightLegend() {
  return (
    <ul className={styles.legend} aria-label="Highlight legend">
      {(['Source', 'Matches', 'Selected', 'Hover'] as const).map((label) => {
        const source = label === 'Source',
          selected = label === 'Selected',
          hover = label === 'Hover';
        const fill = source
          ? 'none'
          : selected
            ? colours.selected
            : hover
              ? colours.hover
              : colours.match;
        const stroke = source
          ? colours.source
          : selected
            ? colours.light
            : hover
              ? colours.hover
              : colours.matchOutline;
        return (
          <li key={label}>
            <svg className={styles.swatch} viewBox="0 0 24 24" aria-hidden="true">
              <title>{label} highlight</title>
              {(selected || hover) && (
                <rect
                  x="7"
                  y="7"
                  width="10"
                  height="10"
                  fill="none"
                  stroke={colours.contrast}
                  strokeWidth="5"
                />
              )}
              <rect
                x="7"
                y="7"
                width="10"
                height="10"
                fill={fill}
                stroke={stroke}
                strokeWidth={selected ? 1.5 : hover ? 2.5 : 2}
                strokeDasharray={label === 'Matches' ? '4 3' : undefined}
              />
              {selected && (
                <>
                  <path
                    d="M9 4 H4 V9 M15 4 H20 V9 M4 15 V20 H9 M20 15 V20 H15"
                    fill="none"
                    stroke={colours.contrast}
                    strokeWidth="3"
                  />
                  <path
                    d="M9 4 H4 V9 M15 4 H20 V9 M4 15 V20 H9 M20 15 V20 H15"
                    fill="none"
                    stroke={colours.light}
                    strokeWidth="1.5"
                  />
                </>
              )}
            </svg>
            <span>{label}</span>
          </li>
        );
      })}
    </ul>
  );
}
