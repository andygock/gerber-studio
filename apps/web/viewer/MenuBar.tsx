'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '../ui/Tooltip';
import styles from './MenuBar.module.css';
import { fixedMenuShortcuts } from './navigation';

export interface MenuAction {
  id?: string;
  submenu?: boolean;
  label: string;
  // Keep presentation hints separate from command identity/guards; profile changes only update hints.
  shortcut?: string;
  run: () => void;
  disabled?: boolean;
  checked?: boolean;
}
// One menu model serves the viewer and the application header; an optional portal avoids a second menu row.
export function MenuBar({
  menus,
  host,
  shortcutFor,
}: {
  host?: HTMLElement | null | undefined;
  menus: readonly { label: string; actions: readonly MenuAction[] }[];
  shortcutFor?: (label: string) => string | undefined;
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
  // Arrow navigation wraps across menus; an already open menu stays expanded as focus moves.
  const adjacent = (label: string, direction: number, expand: boolean) => {
    const index = menus.findIndex((menu) => menu.label === label);
    const next = menus[(index + direction + menus.length) % menus.length];
    if (!next) return;
    triggers.current.get(next.label)?.focus();
    setOpen(expand ? next.label : null);
  };
  const bar = (
    <nav
      className={styles.bar}
      aria-label={host ? 'Application menus' : 'Viewer menus'}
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
            onPointerEnter={() => {
              if (open && open !== menu.label) setOpen(menu.label);
            }}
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
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                adjacent(menu.label, event.key === 'ArrowLeft' ? -1 : 1, open !== null);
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
                if (
                  event.key === 'ArrowRight' &&
                  event.target instanceof HTMLButtonElement &&
                  event.target.getAttribute('aria-haspopup') === 'menu'
                ) {
                  event.preventDefault();
                  event.target.click();
                  return;
                }
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault();
                  adjacent(menu.label, event.key === 'ArrowLeft' ? -1 : 1, true);
                }
                if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                  event.preventDefault();
                  // Only enabled actions participate in menu navigation, including Home/End and wrapping arrows.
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
                <Tooltip
                  asChild
                  key={action.label}
                  description={menuActionText(action, shortcutFor)}
                >
                  {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: checked actions use menuitemcheckbox; ordinary actions omit aria-checked. */}
                  <button
                    type="button"
                    role={action.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                    aria-checked={action.checked}
                    aria-haspopup={action.submenu ? 'menu' : undefined}
                    disabled={action.disabled}
                    aria-label={action.label}
                    onClick={() => {
                      close();
                      action.run();
                    }}
                  >
                    <span>{action.checked === undefined ? '' : action.checked ? '✓' : '○'}</span>
                    {menuActionText(action, shortcutFor)}
                  </button>
                </Tooltip>
              ))}
            </div>
          )}
        </div>
      ))}
    </nav>
  );
  // A null host reserves the header during hydration. Standalone viewers omit the host entirely.
  return host === null ? null : host ? createPortal(bar, host) : bar;
}

// Shared by dropdown/context menus so custom and profile shortcuts never diverge visually.
export function menuActionText(
  action: MenuAction,
  shortcutFor?: (label: string) => string | undefined,
): string {
  const shortcut =
    shortcutFor?.(action.label) ?? action.shortcut ?? fixedMenuShortcuts[action.label];
  return shortcut ? `${action.label} (${shortcut})` : action.label;
}
