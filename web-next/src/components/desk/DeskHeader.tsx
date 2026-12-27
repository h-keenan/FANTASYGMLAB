import Link from "next/link";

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
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
            <circle cx="16" cy="7" r="2.6" />
            <circle cx="8" cy="17" r="2.6" />
          </svg>
        </Link>
      ) : null}
    </header>
  );
}
