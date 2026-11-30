'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Tooltip } from '../ui/Tooltip';
import styles from './ContextMenu.module.css';
import { type MenuAction, menuActionText } from './MenuBar';

export function ContextMenu({
  position,
  actions,
  onClose,
  label = 'Canvas actions',
  shortcutFor,
}: {
  position: { x: number; y: number };
  actions: readonly MenuAction[];
  onClose: (restoreFocus: boolean) => void;
  label?: string;
  shortcutFor?: (label: string) => string | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [location, setLocation] = useState(position);
  // Measure and clamp client-coordinate placement before paint; keyboard focus skips disabled actions.
  useLayoutEffect(() => {
    const menu = root.current;
    if (!menu) return;
    const bounds = menu.getBoundingClientRect();
    setLocation({
      x: Math.max(4, Math.min(position.x, window.innerWidth - bounds.width - 4)),
      y: Math.max(4, Math.min(position.y, window.innerHeight - bounds.height - 4)),
    });
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [position]);
  useEffect(() => {
    // Outside clicks keep focus at their target; explicit cancellation can restore focus to the owner.
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onClose(false);
    };
    const close = () => onClose(true);
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [onClose]);
  return (
    <div
      ref={root}
      className={styles.menu}
      role="menu"
      aria-label={label}
      style={{ left: location.x, top: location.y }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onClose(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' || event.key === 'Tab') {
          if (event.key === 'Escape') event.preventDefault();
          onClose(event.key === 'Escape');
        }
        if (
          event.key === 'ArrowRight' &&
          event.target instanceof HTMLButtonElement &&
          event.target.getAttribute('aria-haspopup') === 'menu'
        ) {
          event.preventDefault();
          event.target.click();
          return;
        }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          const buttons = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
          );
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? buttons.length - 1
                : (current + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
          buttons[next]?.focus();
        }
      }}
    >
      {actions.map((action) => (
        <Tooltip
          asChild
          key={action.id ?? action.label}
          description={menuActionText(action, shortcutFor)}
        >
          {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: checked actions use menuitemcheckbox; ordinary actions omit aria-checked. */}
          <button
            type="button"
            aria-label={action.label}
            role={action.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={action.checked}
            aria-haspopup={action.submenu ? 'menu' : undefined}
            disabled={action.disabled}
            onClick={() => {
              onClose(true);
              action.run();
            }}
          >
            <span>{action.checked === undefined ? '' : action.checked ? '✓' : '○'}</span>
            {menuActionText(action, shortcutFor)}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
