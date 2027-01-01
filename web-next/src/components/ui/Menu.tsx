"use client";

import Link from "next/link";
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import type { IconName } from "@/lib/iconNames";

import { Icon } from "./Icon";
import "./ui.css";

/**
 * THE menu (Apple dark look; twin of mobile/src/components/Menu.tsx, same item shape). A button that opens a short
 * popover list of actions: a 20px-radius card, rows with an optional leading 20px icon and no lines between them, at least 44px
 * tall, and a destructive item last with one divider above it in the danger colour. Closes on Escape, outside
 * click, or choosing an item; arrow keys move between items. Per the WAI-ARIA menu button pattern, choosing an action puts focus
 * back on the trigger (unless the item navigates, or opens something that took focus itself) and Tab closes the menu. Use it for 2 to 7 actions on one object; anything longer or
 * with inputs is a Sheet.
 */
export type MenuItem = {
  key: string;
  label: string;
  onSelect?: () => void;
  href?: string;
  destructive?: boolean;
  /** A leading 20px glyph from the shared icon set. Every menu item has one; decorative (the label names the item). */
  icon?: IconName;
  disabled?: boolean;
  /** Ask once before acting: the first tap turns the label into "Tap again to confirm" (reverts after 4 s), the second runs onSelect. */
  confirm?: boolean;
  /** The current choice in a single-choice menu (a filter): drawn with a check and announced as checked. */
  selected?: boolean;
};

/**
 * The list is portaled to <body> and placed with position: fixed from the trigger's rectangle, so no ancestor's stacking
 * context (a glass Surface's backdrop-filter) or overflow can paint over or clip it. It follows the trigger on scroll and
 * resize, flips above the trigger when there is no room below, and sits on its own layer above pop-ups (--z-overlay-menu).
 */
const noopSubscribe = () => () => {};
const EDGE = 8;
const GAP = 4;

function placeList(trigger: HTMLElement, list: HTMLElement, align: "start" | "end"): CSSProperties {
  const t = trigger.getBoundingClientRect();
  const height = list.offsetHeight;
  const width = list.offsetWidth;
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  const below = vh - t.bottom - GAP - EDGE;
  const above = t.top - GAP - EDGE;
  const up = height > below && above > below;
  const top = up ? Math.max(EDGE, t.top - GAP - height) : t.bottom + GAP;
  const wanted = align === "end" ? t.right - width : t.left;
  const left = Math.min(Math.max(EDGE, wanted), Math.max(EDGE, vw - width - EDGE));
  return { position: "fixed", top, left, right: "auto", maxHeight: Math.max(120, (up ? above : below)), overflowY: "auto" };
}

export const MENU_CONFIRM_LABEL = "Tap again to confirm";
const MENU_CONFIRM_MS = 4000;

export function Menu({ label, trigger, items, align = "end", testId = "menu" }: { label: string; trigger: ReactNode; items: readonly MenuItem[]; align?: "start" | "end"; testId?: string }) {
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<CSSProperties | null>(null);
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const ordered = [...items.filter((i) => !i.destructive), ...items.filter((i) => i.destructive)];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (root.current && !root.current.contains(target) && !listRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const trigger = root.current?.querySelector<HTMLElement>("[aria-haspopup]");
      if (trigger && listRef.current) setPlaced(placeList(trigger, listRef.current, align));
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, align, items.length]);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(null), MENU_CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);

  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled]),[role="menuitemradio"]:not([disabled])')?.focus();
  }, [open]);

  const focusTrigger = () => root.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();

  // After an action runs, focus would be lost with the closing list. Give it back to the trigger on the next frame, but only if
  // nothing else took it meanwhile (a dialog the action opened moves focus into itself): focus left on the page body or inside
  // the removed list is the lost case.
  const restoreFocusAfterAction = () => {
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected || root.current?.contains(active) || listRef.current?.contains(active)) focusTrigger();
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      focusTrigger();
      return;
    }
    if (e.key === "Tab") {
      // Close without trapping: focus goes to the trigger first, so Tab then moves on to the next control after it (Shift+Tab to the one before).
      if (open) {
        focusTrigger();
        setOpen(false);
      }
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const els = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled]),[role="menuitemradio"]:not([disabled])') ?? [])];
    if (!els.length) return;
    e.preventDefault();
    const at = els.indexOf(document.activeElement as HTMLElement);
    els[(at + (e.key === "ArrowDown" ? 1 : -1) + els.length) % els.length]?.focus();
  };

  return (
    <div ref={root} className="ui-menu" data-testid={testId} onKeyDown={onKeyDown}>
      <button type="button" className="ui-menu-trigger" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={label} onClick={() => {
          setArmed(null);
          setOpen((o) => !o);
        }}>
        {trigger}
      </button>
      {open && mounted ? createPortal(
        <div id={id} ref={listRef} role="menu" aria-label={label} className="ui-menu-list" data-align={align} style={placed ?? { position: "fixed", top: 0, left: 0, visibility: "hidden" }}>
          {ordered.map((item, index) => {
            const common = { role: item.selected === undefined ? "menuitem" : "menuitemradio", "aria-checked": item.selected, className: "ui-menu-item", "data-destructive": item.destructive ? "true" : undefined } as const;
            const choose = () => {
              if (item.confirm && armed !== item.key) {
                setArmed(item.key);
                return;
              }
              setOpen(false);
              item.onSelect?.();
              // A link item navigates away; focus belongs to the new page.
              if (!item.href) restoreFocusAfterAction();
            };
            // One divider, above the first destructive item, and only when something calm comes before it.
            const divider = item.destructive && index > 0 && !ordered[index - 1].destructive ? <div key={`${item.key}-divider`} role="separator" className="ui-menu-divider" /> : null;
            const icon = item.icon ? <Icon name={item.icon} size="md" /> : null;
            if (item.href) {
              return (
                <Fragment key={item.key}>
                  {divider}
                  <Link href={item.href} onClick={choose} {...common}>
                    {icon}
                    <span className="flex-1">{item.label}</span>
                  </Link>
                </Fragment>
              );
            }
            return (
              <Fragment key={item.key}>
                {divider}
                <button type="button" disabled={item.disabled} onClick={choose} {...common}>
                  {icon}
                  <span className="flex-1">{item.confirm && armed === item.key ? MENU_CONFIRM_LABEL : item.label}</span>
                  {item.selected ? <Icon name="check" size="sm" /> : null}
                </button>
              </Fragment>
            );
          })}
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
