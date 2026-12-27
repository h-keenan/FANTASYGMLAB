"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { Icon } from "./Icon";
import "./ui.css";

/**
 * THE menu (Apple dark look; twin of mobile/src/components/Menu.tsx, same item shape). A button that opens a short
 * popover list of actions: solid card, rows, a destructive item last in the danger colour. Closes on Escape, outside
 * click, or choosing an item; arrow keys move between items. Use it for 2 to 7 actions on one object; anything longer or
 * with inputs is a Sheet.
 */
export type MenuItem = {
  key: string;
  label: string;
  onSelect?: () => void;
  href?: string;
  destructive?: boolean;
  disabled?: boolean;
  /** Ask once before acting: the first tap turns the label into "Tap again to confirm" (reverts after 4 s), the second runs onSelect. */
  confirm?: boolean;
  /** The current choice in a single-choice menu (a filter): drawn with a check and announced as checked. */
  selected?: boolean;
};

export const MENU_CONFIRM_LABEL = "Tap again to confirm";
const MENU_CONFIRM_MS = 4000;

export function Menu({ label, trigger, items, align = "end", testId = "menu" }: { label: string; trigger: ReactNode; items: readonly MenuItem[]; align?: "start" | "end"; testId?: string }) {
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const ordered = [...items.filter((i) => !i.destructive), ...items.filter((i) => i.destructive)];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(null), MENU_CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);

  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      root.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const els = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])];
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
      {open ? (
        <div id={id} role="menu" aria-label={label} className="ui-menu-list" data-align={align}>
          {ordered.map((item) => {
            const common = { role: item.selected === undefined ? "menuitem" : "menuitemradio", "aria-checked": item.selected, className: "ui-menu-item", "data-destructive": item.destructive ? "true" : undefined } as const;
            const choose = () => {
              if (item.confirm && armed !== item.key) {
                setArmed(item.key);
                return;
              }
              setOpen(false);
              item.onSelect?.();
            };
            if (item.href) {
              return (
                <Link key={item.key} href={item.href} onClick={choose} {...common}>
                  {item.label}
                </Link>
              );
            }
            return (
              <button key={item.key} type="button" disabled={item.disabled} onClick={choose} {...common}>
                <span className="flex-1">{item.confirm && armed === item.key ? MENU_CONFIRM_LABEL : item.label}</span>
                {item.selected ? <Icon name="check" size="sm" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
