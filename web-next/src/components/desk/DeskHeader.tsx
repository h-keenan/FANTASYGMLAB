import Link from "next/link";

import "./desk.css";

/**
 * The Desk's header: title, one summary line and Edit. A component of its own, apart from the content sections, so a visual
 * header area can be placed here later without touching any section. Mobile twin: mobile/src/components/desk/DeskHeader.tsx.
 */
export function DeskHeader({ title = "The Desk", summary, editHref }: { title?: string; summary?: string; editHref?: string }) {
  return (
    <header className="desk-head" data-testid="desk-header">
      <div>
        <h1 id="desk-title" className="desk-title">
          {title}
        </h1>
        {summary ? <p className="desk-summary">{summary}</p> : null}
      </div>
      {editHref ? (
        <Link href={editHref} className="desk-edit">
          Edit
        </Link>
      ) : null}
    </header>
  );
}
