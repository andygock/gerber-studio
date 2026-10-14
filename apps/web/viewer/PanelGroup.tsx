import { type ReactNode, useId, useState } from 'react';
import styles from './PanelGroup.module.css';

// Hidden panels remain mounted: changing tabs must preserve form inputs and pending tool state.
export function PanelGroup({
  label,
  tabs,
  active,
  available,
  onActive,
}: {
  label: string;
  tabs: readonly { id: string; label: string; content: ReactNode }[];
  active: string;
  available?: readonly string[];
  onActive: (id: string) => void;
}) {
  const id = useId();
  const [collapsed, setCollapsed] = useState(false);
  // Keep dormant forms mounted, but remove unavailable triggers and fall back without running tool actions.
  const shown = available ? tabs.filter((tab) => available.includes(tab.id)) : tabs;
  const selected = shown.some((tab) => tab.id === active) ? active : shown[0]?.id;
  return (
    <section
      className={styles.group}
      aria-label={label}
      data-collapsed={collapsed}
      hidden={!shown.length}
    >
      <header className={styles.header}>
        <div role="tablist" aria-label={label} className={styles.tabs}>
          {shown.map((tab, index) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${id}-tab-${tab.id}`}
              aria-controls={`${id}-panel-${tab.id}`}
              aria-selected={selected === tab.id}
              tabIndex={selected === tab.id ? 0 : -1}
              onClick={() => {
                onActive(tab.id);
                setCollapsed(false);
              }}
              onKeyDown={(event) => {
                const next =
                  event.key === 'ArrowRight'
                    ? (index + 1) % shown.length
                    : event.key === 'ArrowLeft'
                      ? (index + shown.length - 1) % shown.length
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? shown.length - 1
                          : null;
                if (next === null) return;
                event.preventDefault();
                const target = shown[next];
                if (target) {
                  onActive(target.id);
                  setCollapsed(false);
                  document.getElementById(`${id}-tab-${target.id}`)?.focus();
                }
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${label}`}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? '»' : '«'}
        </button>
      </header>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${id}-panel-${tab.id}`}
          aria-labelledby={`${id}-tab-${tab.id}`}
          hidden={collapsed || selected !== tab.id}
          className={styles.content}
        >
          {tab.content}
        </div>
      ))}
    </section>
  );
}

// Full-width section headers replace native disclosure triangles, with an explicit plus/minus control.
export function PanelSection({
  title,
  children,
  defaultOpen = false,
}: {
  title: ReactNode;
  children?: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className={styles.section}>
      <button
        type="button"
        className={styles.sectionHeader}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span>{title}</span>
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
