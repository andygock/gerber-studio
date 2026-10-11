'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './MenuBar.module.css';

export interface MenuAction {
  label: string;
  run: () => void;
  disabled?: boolean;
  checked?: boolean;
}
export function MenuBar({
  menus,
}: {
  menus: readonly { label: string; actions: readonly MenuAction[] }[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(null);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);
  const close = () => {
    if (open) triggers.current.get(open)?.focus();
    setOpen(null);
  };
  return (
    <nav
      className={styles.bar}
      aria-label="Viewer menus"
      ref={root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(null);
      }}
    >
      {menus.map((menu) => (
        <div className={styles.group} key={menu.label}>
          <button
            type="button"
            aria-label={`${menu.label} menu`}
            aria-haspopup="menu"
            aria-expanded={open === menu.label}
            ref={(button) => {
              if (button) triggers.current.set(menu.label, button);
            }}
            onClick={() => setOpen(open === menu.label ? null : menu.label)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') close();
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setOpen(menu.label);
                requestAnimationFrame(() =>
                  root.current
                    ?.querySelector<HTMLButtonElement>('[role="menu"] button:not(:disabled)')
                    ?.focus(),
                );
              }
            }}
          >
            {menu.label}
          </button>
          {open === menu.label && (
            <div
              className={styles.menu}
              role="menu"
              aria-label={`${menu.label} menu`}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  close();
                }
                if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                  event.preventDefault();
                  const buttons = Array.from(
                    event.currentTarget.querySelectorAll<HTMLButtonElement>(
                      'button:not(:disabled)',
                    ),
                  );
                  const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
                  const next =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? buttons.length - 1
                        : (current + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) %
                          buttons.length;
                  buttons[next]?.focus();
                }
              }}
            >
              {menu.actions.map((action) => (
                // biome-ignore lint/a11y/useAriaPropsSupportedByRole: checked actions use menuitemcheckbox; ordinary actions omit aria-checked.
                <button
                  key={action.label}
                  type="button"
                  role={action.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                  aria-checked={action.checked}
                  disabled={action.disabled}
                  onClick={() => {
                    close();
                    action.run();
                  }}
                >
                  <span>{action.checked === undefined ? '' : action.checked ? '✓' : '○'}</span>
                  {action.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}
