import Link from "next/link";

import { Icon } from "@/components/ui/Icon";

import "./desk.css";

/**
 * The Desk's header: title, one summary line and one plain icon button, "Desk settings". A component of its own, apart from the
 * content, so a visual header area can be placed here later without touching any panel. Mobile twin:
 * mobile/src/components/desk/DeskHeader.tsx. No settings live on the Desk itself.
 */
export function DeskHeader({ title = "The Desk", summary, settingsHref }: { title?: string; summary?: string; settingsHref?: string }) {
  return (
    <header className="desk-head" data-testid="desk-header">
      <div>
        <h1 id="desk-title" className="desk-title">
          {title}
        </h1>
        {summary ? <p className="desk-summary">{summary}</p> : null}
      </div>
      {settingsHref ? (
        <Link href={settingsHref} className="desk-gear" aria-label="Desk settings">
          <Icon name="sliders" size="lg" />
        </Link>
      ) : null}
    </header>
  );
}
