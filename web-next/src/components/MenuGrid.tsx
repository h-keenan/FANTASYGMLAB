"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { NavDestinationGlyph, type NavGlyphName } from "@/components/NavDestinationGlyph";
import { NavProMarker } from "@/components/NavProMarker";

export interface MenuGridItem {
  key: string;
  /** The short name under the icon. */
  label: string;
  /** The full name, for a screen reader. */
  name: string;
  href: string;
  glyph: NavGlyphName;
  color: string;
  /** Draw the gold Pro marker (a paid page and the person is on Free). */
  pro: boolean;
}

/** A heading over a group of the header menu, with a quiet link on its right when there is one. */
export function MenuHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-caption font-extrabold" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
        {children}
      </h3>
      {action}
    </div>
  );
}

/**
 * A grid of page icons for the header menu: five across (four under 360px, so a label never gets cut off). Each cell is one link of at least
 * 44px; the page you are on is marked (aria-current) and tapping it only closes the menu. Labels are short, the full name is the spoken one.
 */
export function MenuGrid({ items, onClose, label }: { items: readonly MenuGridItem[]; onClose: () => void; label: string }) {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label={label} className="grid grid-cols-4 gap-1 min-[360px]:grid-cols-5" data-testid="menu-grid">
      {items.map((item) => {
        const base = item.href.split("?")[0]!.split("#")[0]!;
        const here = !item.href.includes("#") && (pathname === base || pathname.startsWith(`${base}/`));
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-label={item.pro ? `${item.name}, Pro` : item.name}
            aria-current={here ? "page" : undefined}
            onClick={(e) => {
              if (here) e.preventDefault();
              onClose();
            }}
            data-testid="menu-grid-cell"
            className="relative flex min-h-14 min-w-0 flex-col items-center gap-1 px-0.5 py-2 text-center"
            style={{ borderRadius: "var(--radius-control)", background: here ? "var(--color-accent-soft)" : undefined }}
          >
            <span aria-hidden="true" style={{ color: item.color }}>
              <NavDestinationGlyph name={item.glyph} size={22} />
            </span>
            <span aria-hidden="true" className="w-full break-words text-caption font-bold leading-tight" style={{ color: here ? "var(--color-accent)" : "var(--color-text-primary)" }}>
              {item.label}
            </span>
            {item.pro ? (
              <span className="absolute right-0 top-0" aria-hidden="true">
                <NavProMarker />
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
