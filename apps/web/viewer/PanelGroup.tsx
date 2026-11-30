import { type ReactNode, useEffect, useId, useRef } from 'react';
import { Tooltip } from '../ui/Tooltip';
import styles from './PanelGroup.module.css';
import { useSessionSetting } from './session-setting';

// Hidden panels remain mounted: changing tabs must preserve form inputs and pending tool state.
export function PanelGroup({
  label,
  tabs,
  active,
  unavailable,
  expandRequest,
  onActive,
}: {
  label: string;
  tabs: readonly {
    id: string;
    label: string;
    glyph?: ReactNode;
    description?: string;
    content: ReactNode;
  }[];
  active: string;
  unavailable?: Readonly<Record<string, string | undefined>>;
  expandRequest?: object | null | undefined;
  onActive: (id: string) => void;
}) {
  const id = useId();
  const header = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useSessionSetting(
    'dock.collapsed',
    false,
    (value) => typeof value === 'boolean',
  );
  // An explicit tool request can open the dock even when the requested tab is already selected.
  useEffect(() => {
    if (expandRequest) setCollapsed(false);
  }, [expandRequest, setCollapsed]);
  // Fall back without running tool actions. Keep the requested tab and its form state for later.
  const enabled = tabs.filter((tab) => !unavailable?.[tab.id]);
  const selected = enabled.some((tab) => tab.id === active) ? active : enabled[0]?.id;
  const tabStop = selected ?? tabs[0]?.id;
  function activate(tabId: string) {
    if (unavailable?.[tabId]) return;
    // Clicking the current tool can reopen the dock without cancelling work in that tool.
    if (tabId !== active) onActive(tabId);
    setCollapsed(false);
  }
  return (
    <section
      className={styles.group}
      aria-label={label}
      data-collapsed={collapsed}
      hidden={!tabs.length}
    >
      <header ref={header} className={styles.header}>
        <div role="tablist" aria-label={label} className={styles.tabs}>
          {tabs.map((tab, index) => (
            <Tooltip
              key={tab.id}
              heading={tab.label}
              description={unavailable?.[tab.id] ?? tab.description}
              placementBoundary={header}
            >
              <button
                type="button"
                role="tab"
                id={`${id}-tab-${tab.id}`}
                aria-controls={`${id}-panel-${tab.id}`}
                aria-selected={selected === tab.id}
                aria-disabled={unavailable?.[tab.id] ? true : undefined}
                aria-label={tab.label}
                className={tab.glyph ? styles.glyph : undefined}
                tabIndex={tabStop === tab.id ? 0 : -1}
                onClick={() => activate(tab.id)}
                onKeyDown={(event) => {
                  const next =
                    event.key === 'ArrowRight'
                      ? (index + 1) % tabs.length
                      : event.key === 'ArrowLeft'
                        ? (index + tabs.length - 1) % tabs.length
                        : event.key === 'Home'
                          ? 0
                          : event.key === 'End'
                            ? tabs.length - 1
                            : null;
                  if (next === null) return;
                  event.preventDefault();
                  const target = tabs[next];
                  if (target) {
                    // Disabled tabs accept focus so keyboard users can read the reason in the tooltip.
                    activate(target.id);
                    document.getElementById(`${id}-tab-${target.id}`)?.focus();
                  }
                }}
              >
                {tab.glyph ?? tab.label}
              </button>
            </Tooltip>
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
  sessionKey,
}: {
  title: ReactNode;
  children?: ReactNode;
  defaultOpen?: boolean;
  sessionKey?: string;
}) {
  const [open, setOpen] = useSessionSetting(
    sessionKey,
    defaultOpen,
    (value) => typeof value === 'boolean',
  );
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
