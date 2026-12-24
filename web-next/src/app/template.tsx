import type { ReactNode } from "react";

import { MAIN_CONTENT_ID } from "@/lib/mainContent";

/**
 * Route / tab transition (design audit step 2): a template remounts on every
 * navigation, so the new page fades in and rises 6px (`--motion-rise`) over
 * `--motion-standard` (180ms) instead of hard-cutting. Opacity + transform only;
 * every `position: fixed` layer is portaled to <body> (ui/OverlayPortal), so the
 * brief transform cannot become their containing block. `backwards` fill, so
 * nothing is left applied once it ends. The wrapper keeps the flex chain the
 * pages rely on (`flex flex-col flex-auto` under AppContentShell). Off under
 * prefers-reduced-motion (see `.route-fade` in globals.css).
 */
export default function Template({ children }: { children: ReactNode }) {
  return <div id={MAIN_CONTENT_ID} className="route-fade flex flex-col flex-auto">{children}</div>;
}
