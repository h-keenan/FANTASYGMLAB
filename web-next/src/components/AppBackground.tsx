import { LOOK } from "@/lib/look";

import "./AppBackground.css";

/**
 * THE one ambient page background (web twin of mobile/src/components/AppBackground.tsx). It is plain while lib/look.ts says
 * `background: "plain"` (the "Apple dark" look): it renders nothing, so the page is the flat `--color-bg`. Setting `"ambient"`
 * brings back the soft drifting aurora, and nothing else in the app paints a page background, so that one line is the whole switch.
 */
export function AppBackground() {
  if (LOOK.background !== "ambient") return null;
  return (
    <>
      <div className="app-background-aurora app-background-aurora--top" aria-hidden="true" />
      <div className="app-background-aurora app-background-aurora--mid" aria-hidden="true" />
      <div className="app-background-aurora app-background-aurora--low" aria-hidden="true" />
    </>
  );
}
