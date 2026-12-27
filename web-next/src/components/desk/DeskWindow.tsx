import type { ReactNode } from "react";

import { LOOK } from "@/lib/look";

import "./DeskSurface.css";
import "./desk.css";

/**
 * The Desk's one panel surface (web twin of mobile/src/components/desk/DeskWindow.tsx), shared by every home panel so a look
 * change is made once. lib/look.ts `deskWindow` picks frosted or solid; the blur itself lives in DeskSurface.css (the one file the
 * look guard allows to paint it) and drops to solid when blur is unsupported or Reduce Transparency is on.
 */
export function DeskWindow({ children, className = "", testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <div className={`desk-window ${className}`.trim()} data-look={LOOK.deskWindow} data-testid={testId}>
      {children}
    </div>
  );
}
