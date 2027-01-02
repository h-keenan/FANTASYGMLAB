/**
 * Inline boot script: marks <html data-session-hint> when this browser holds a saved sign-in AND the phone shell (header + bottom bar)
 * is on for it, before the first paint. With the hint a page already has its final frame while the session is still being read: a
 * computer-width page leaves room for the side menu, the phone shows the one-line header height, and the family tab strip (which the
 * bottom bar replaces on phones) is not drawn only to be taken away a moment later. See globals.css (`.app-shell`, `.wide-header-row`,
 * `.page-family-strip`). The script only asks whether a key exists (never reads the token) and is constant per build, so the CSP
 * allows it by hash like the other boot scripts. The shell switches that turn the phone shell off (build env, `?nav=off`, a remembered
 * `off`) leave the hint unset, so the legacy layout keeps its own tabs.
 */
/** The remembered shell choice (lib/shellNav.ts SHELL_NAV_STORAGE_KEY; copied here because the edge proxy imports this file and must not pull in the nav code; sessionHint.test.ts pins them equal). */
export const NAV_STORAGE_KEY = "fgl:nav";

export function sessionHintScript(storageKey: string, shellEnv: string | undefined, navStorageKey: string = NAV_STORAGE_KEY): string {
  const env = (shellEnv ?? "on").toLowerCase();
  // Only the default ("on") stages are sure of the phone shell for every signed-in browser; off and founder-only builds never set the hint.
  if (env !== "on") return "";
  return (
    `try{var q=new URLSearchParams(location.search).get("nav");` +
    `if(q!=="off"&&!(q!=="bottom"&&localStorage.getItem(${JSON.stringify(navStorageKey)})==="off")&&localStorage.getItem(${JSON.stringify(storageKey)}))` +
    `document.documentElement.setAttribute("data-session-hint","1")}catch(e){}`
  );
}
