'use client';

import {
  cloneElement,
  createContext,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import styles from './Tooltip.module.css';
import { placeTooltip, type TooltipPoint, tooltipHoverDelay } from './tooltip-placement';

export const TipsEnabled = createContext(true);

const focusDelay = 500;
const leaveDelay = 260;
let dismissCurrent: (() => void) | undefined;

type TriggerProps = Pick<
  HTMLAttributes<HTMLElement>,
  | 'aria-describedby'
  | 'aria-description'
  | 'onPointerEnter'
  | 'onPointerLeave'
  | 'onFocus'
  | 'onBlur'
>;

// Keep the description available to assistive technology before the floating tooltip opens.
export function Tooltip({
  heading,
  description,
  content,
  placementBoundary,
  asChild = false,
  children,
}: {
  heading?: string;
  description: string | undefined;
  content?: ReactNode;
  // Use this group for keyboard placement and when weighing overlap for hover tips.
  placementBoundary?: RefObject<HTMLElement | null>;
  // Anchor to the DOM child when a wrapper would change layout or HTML semantics.
  asChild?: boolean;
  children: ReactElement<TriggerProps>;
}) {
  const tipsEnabled = useContext(TipsEnabled);
  const id = useId();
  const anchor = useRef<HTMLElement>(null);
  const pointerOrigin = useRef<TooltipPoint | undefined>(undefined);
  const popup = useRef<HTMLDivElement>(null);
  const focus = useRef(false);
  const hover = useRef(false);
  const hoveredPopup = useRef(false);
  const stopWatching = useRef<(() => void) | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [portalHost, setPortalHost] = useState<Element | null>(null);
  const describedBy = children.props['aria-describedby'];
  const hasDescription = !!description;
  const visible = tipsEnabled && !!portalHost && hasDescription;

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      stopWatching.current?.();
    },
    [],
  );

  const dismiss = useCallback(() => {
    clearTimeout(timer.current);
    hoveredPopup.current = false;
    pointerOrigin.current = undefined;
    stopWatching.current?.();
    stopWatching.current = undefined;
    setPortalHost(null);
  }, []);

  useEffect(() => {
    if (!tipsEnabled || !hasDescription) dismiss();
  }, [tipsEnabled, hasDescription, dismiss]);

  const scheduleHide = useCallback(() => {
    timer.current = setTimeout(dismiss, leaveDelay);
  }, [dismiss]);

  useLayoutEffect(() => {
    if (!visible || !anchor.current || !popup.current) return;
    const trigger = anchor.current;
    const tooltip = popup.current;
    const boundary =
      placementBoundary?.current ??
      trigger.closest('[role="menu"], [role="toolbar"], fieldset, [data-command-line]');

    const pointer = pointerOrigin.current;
    const localControls = pointer
      ? (boundary ?? trigger.closest('nav, form, section, dialog'))?.querySelectorAll(
          'button, input, select, textarea, a[href], [tabindex]',
        )
      : undefined;

    // The portal and cursor share client coordinates. Use nearby controls and major
    // workspace regions to choose a side without moving the tip away from its anchor.
    let popupBounds: { left: number; top: number; right: number; bottom: number } | undefined;
    function position() {
      const bounds = trigger.getBoundingClientRect();
      const { width, height } = tooltip.getBoundingClientRect();
      const viewport = {
        left: 0,
        top: 0,
        right: document.documentElement.clientWidth || window.innerWidth,
        bottom: document.documentElement.clientHeight || window.innerHeight,
      };
      const occupied = Array.from(
        document.querySelectorAll('[data-tooltip-avoid], [role="menu"], [data-command-line]'),
        (element) => element.getBoundingClientRect(),
      );
      if (localControls) {
        for (const control of localControls) {
          if (control !== trigger) occupied.push(control.getBoundingClientRect());
        }
      }
      const placement = placeTooltip(
        bounds,
        boundary?.getBoundingClientRect() ?? bounds,
        { width, height },
        viewport,
        occupied,
        pointer,
      );
      const inView =
        trigger.getClientRects().length &&
        bounds.bottom > viewport.top &&
        bounds.top < viewport.bottom &&
        bounds.right > viewport.left &&
        bounds.left < viewport.right;
      tooltip.toggleAttribute('data-positioned', !!placement && !!inView);
      popupBounds = undefined;
      if (placement && inView) {
        tooltip.style.setProperty('--tooltip-x', `${placement.x}px`);
        tooltip.style.setProperty('--tooltip-y', `${placement.y}px`);
        popupBounds = {
          left: placement.x,
          top: placement.y,
          right: placement.x + width,
          bottom: placement.y + height,
        };
      }
    }

    function trackPopupHover(event: PointerEvent) {
      // Keep the text hoverable while pointer input still reaches the surface underneath.
      if (event.pointerType === 'touch') return;
      const bounds = popupBounds;
      const inside =
        !!bounds &&
        event.clientX >= bounds.left &&
        event.clientX < bounds.right &&
        event.clientY >= bounds.top &&
        event.clientY < bounds.bottom;
      if (inside === hoveredPopup.current) return;
      hoveredPopup.current = inside;
      if (inside) clearTimeout(timer.current);
      else if (!hover.current && !focus.current) scheduleHide();
    }

    position();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position);
    observer?.observe(trigger);
    observer?.observe(tooltip);
    if (boundary && boundary !== trigger) observer?.observe(boundary);
    window.addEventListener('resize', position);
    window.addEventListener('pointermove', trackPopupHover, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('pointermove', trackPopupHover, true);
    };
  }, [visible, placementBoundary, scheduleHide]);

  function scheduleShow(delay: number, cursor?: TooltipPoint) {
    clearTimeout(timer.current);
    if (!tipsEnabled || portalHost || !hasDescription) return;
    stopWatching.current?.();
    function interruptKey(event: KeyboardEvent) {
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) dismiss();
    }
    const trackPointer = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') cursor = { x: event.clientX, y: event.clientY };
    };
    if (cursor) window.addEventListener('pointermove', trackPointer, true);
    // Watch only during the delay and while open. Inputs, wheel and scroll dismiss the
    // bubble without stopping the underlying gesture or swallowing the keystroke.
    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('wheel', dismiss, true);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('keydown', interruptKey, true);
    stopWatching.current = () => {
      window.removeEventListener('pointermove', trackPointer, true);
      window.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('wheel', dismiss, true);
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('keydown', interruptKey, true);
      if (dismissCurrent === dismiss) dismissCurrent = undefined;
    };
    timer.current = setTimeout(() => {
      if (!anchor.current?.isConnected) {
        dismiss();
        return;
      }
      // Use the latest pointer position when the dwell ends, then hold still so
      // the user can move into the tooltip to read it.
      window.removeEventListener('pointermove', trackPointer, true);
      dismissCurrent?.();
      pointerOrigin.current = cursor;
      dismissCurrent = dismiss;
      // Native modal dialogs are in the top layer, so their tooltips must live inside the dialog.
      setPortalHost(anchor.current.closest('dialog[open]') ?? document.body);
    }, delay);
  }

  const pointerEnter: TriggerProps['onPointerEnter'] = (event) => {
    // Pointer events can reach disabled controls so their unavailable-state help can open.
    if (event.pointerType === 'touch' || event.buttons) return;
    anchor.current = event.currentTarget;
    hover.current = true;
    scheduleShow(tooltipHoverDelay, { x: event.clientX, y: event.clientY });
  };
  const pointerLeave: TriggerProps['onPointerLeave'] = (event) => {
    if (event.pointerType === 'touch') return;
    hover.current = false;
    if (!focus.current && !hoveredPopup.current) {
      clearTimeout(timer.current);
      if (portalHost) scheduleHide();
      else dismiss();
    }
  };
  const focusTrigger: TriggerProps['onFocus'] = (event) => {
    // A focus dwell leaves rapid keyboard navigation and typing free of popups.
    if (!event.target.matches(':focus-visible')) return;
    anchor.current = event.currentTarget;
    focus.current = true;
    scheduleShow(focusDelay);
  };
  const blurTrigger = () => {
    focus.current = false;
    if (!hover.current && !hoveredPopup.current) dismiss();
  };

  return (
    <>
      {asChild ? (
        cloneElement(children, {
          // Direct triggers can be table rows or cells, where a sibling description is invalid.
          'aria-description': description ?? children.props['aria-description'],
          onPointerEnter: (event) => {
            children.props.onPointerEnter?.(event);
            pointerEnter(event);
          },
          onPointerLeave: (event) => {
            children.props.onPointerLeave?.(event);
            pointerLeave(event);
          },
          onFocus: (event) => {
            children.props.onFocus?.(event);
            focusTrigger(event);
          },
          onBlur: (event) => {
            children.props.onBlur?.(event);
            blurTrigger();
          },
        })
      ) : (
        // biome-ignore lint/a11y/noStaticElementInteractions: The wrapper observes its control without adding a second focus target.
        <span
          className={styles.anchor}
          onPointerEnter={pointerEnter}
          onPointerLeave={pointerLeave}
          onFocus={focusTrigger}
          onBlur={blurTrigger}
        >
          {cloneElement(children, {
            'aria-describedby': description
              ? [describedBy, id].filter(Boolean).join(' ')
              : describedBy,
          })}
          {description && !visible && (
            <span id={id} hidden>
              {description}
            </span>
          )}
        </span>
      )}
      {visible &&
        portalHost &&
        createPortal(
          <div
            id={id}
            ref={popup}
            className={styles.popup}
            role="tooltip"
            aria-label={content == null ? undefined : description}
          >
            {heading && <strong aria-hidden="true">{heading}</strong>}
            {content ?? description}
          </div>,
          portalHost,
        )}
    </>
  );
}
