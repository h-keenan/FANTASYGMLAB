"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "@/components/ui/Icon";

import "./ui.css";

/**
 * THE grouped settings list (Apple dark look; twin of mobile/src/components/GroupedList.tsx, same props). One solid
 * rounded card of rows: a label on the left; on the right a value, a chevron (tappable rows), or a control such as a
 * Toggle. A destructive row (Delete account, Sign out) is always shown last, centred, in the danger colour: items are
 * sorted so the caller cannot put one in the middle. An optional title sits above the card in normal case and a footnote
 * below it.
 */
export type GroupedListItem = {
  key: string;
  label: string;
  /** Right-aligned value ("Night", "$9"). */
  value?: string;
  /** A switch or other control on the right. A row with a control is not tappable itself. */
  control?: ReactNode;
  onPress?: () => void;
  href?: string;
  /** Chevron on the right. Default: true for a tappable row with no control. */
  chevron?: boolean;
  /** Red, centred and moved to the bottom of the list. Use only for deleting or signing out. */
  destructive?: boolean;
  ariaLabel?: string;
  testId?: string;
};

export function orderGroupedItems(items: readonly GroupedListItem[]): GroupedListItem[] {
  return [...items.filter((i) => !i.destructive), ...items.filter((i) => i.destructive)];
}

export function GroupedList({ title, footnote, items, testId = "grouped-list" }: { title?: string; footnote?: string; items: readonly GroupedListItem[]; testId?: string }) {
  const rows = orderGroupedItems(items);
  return (
    <section className="grouped-list" data-testid={testId}>
      {title ? <h2 className="grouped-list-title">{title}</h2> : null}
      <div className="grouped-list-card">
        {rows.map((item) => {
          const tappable = Boolean((item.onPress || item.href) && !item.control);
          const showChevron = item.chevron ?? (tappable && !item.destructive);
          const body = (
            <>
              <span className="grouped-row-label">{item.label}</span>
              {item.value ? <span className="grouped-row-value">{item.value}</span> : null}
              {item.control ? <span className="grouped-row-control">{item.control}</span> : null}
              {showChevron ? (
                <span className="grouped-row-chevron" aria-hidden="true">
                  <Icon name="chevron-right" size="sm" />
                </span>
              ) : null}
            </>
          );
          const common = { className: "grouped-row", "data-destructive": item.destructive ? "true" : undefined, "data-testid": item.testId } as const;
          if (tappable && item.href) {
            return (
              <Link key={item.key} href={item.href} aria-label={item.ariaLabel} {...common}>
                {body}
              </Link>
            );
          }
          if (tappable) {
            return (
              <button key={item.key} type="button" onClick={item.onPress} aria-label={item.ariaLabel} {...common}>
                {body}
              </button>
            );
          }
          return (
            <div key={item.key} {...common}>
              {body}
            </div>
          );
        })}
      </div>
      {footnote ? <p className="grouped-list-footnote">{footnote}</p> : null}
    </section>
  );
}
