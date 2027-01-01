import type { ReactNode } from "react";

/**
 * The one floating footer: the main button over a soft fade, at the bottom of a scroller (`position: sticky`, so it takes its own space
 * and never covers the last content). Safe-area aware, lifts above the keyboard (`--kb-inset`) and above a page's bottom bar
 * (`--floating-footer-lift`, set by the page wrapper). Use it only where a page has ONE main action: the player pop-up, the welcome
 * steps, the friends league lobby. `note` is the small line above the button (tone "ok" = green), `below` is the one under it.
 * Twin: mobile/src/components/FloatingFooter.tsx.
 */
export function FloatingFooter({ children, note, noteTone, below, className = "" }: { children: ReactNode; note?: ReactNode; noteTone?: "ok"; below?: ReactNode; className?: string }) {
  return (
    <div className={`floating-footer ${className}`.trim()} data-floating-footer="">
      {note ? <div className={`floating-footer__note${noteTone === "ok" ? " floating-footer__note--ok" : ""}`}>{note}</div> : null}
      {children}
      {below ? <div className="floating-footer__note">{below}</div> : null}
    </div>
  );
}
