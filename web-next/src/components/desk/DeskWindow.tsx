import type { ReactNode } from "react";

import "./desk.css";

/**
 * The Desk's one panel surface (web twin of mobile/src/components/desk/DeskWindow.tsx), shared by every home panel and by the
 * Desk's sheets so a look change is made once. lib/look.ts `deskWindow` says whether the Desk is frosted. On the web the
 * frosted value cannot be drawn without a literal blur, which the look guard allows only in its listed files, so the web
 * panel is solid for now: the same file is where it turns on later. Solid is a plain grey card from the surface tokens.
 */
export function DeskWindow({ children, className = "", testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <div className={`desk-window ${className}`.trim()} data-testid={testId}>
      {children}
    </div>
  );
}
