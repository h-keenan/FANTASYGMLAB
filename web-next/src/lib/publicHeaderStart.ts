import { LANDING_CONNECT_PATH } from "@/lib/landingEntry";
import { headerTemplateFor } from "@/lib/appHeader";
import { withUtm } from "@/lib/seasonalLanding";

/** Public pages that are already the connect flow, or carry their own connect button pinned at the top. */
const OWN_CONNECT_SEGMENTS: readonly string[] = ["sample-league", "pricing", "join"];

/**
 * Whether a signed-out visitor sees "Start free" in the header on this page. Not on the landing, onboarding, the paywall, the connect
 * flow or the live draft (immersive pages), and not where the page already pins its own connect button.
 */
export function showsPublicHeaderStart(pathname: string | null | undefined): boolean {
  if (headerTemplateFor(pathname) === "immersive") return false;
  const segment = (pathname || "").split("/").filter(Boolean)[0] ?? "";
  return !OWN_CONNECT_SEGMENTS.includes(segment);
}

/** The landing's connect entry (the same place its big "Connect my league" button goes), tagged as a site call to action. */
export function publicHeaderStartHref(): string {
  const [path, hash = ""] = LANDING_CONNECT_PATH.split("#");
  return `${withUtm(path, "public_header", "header_cta")}#${hash}`;
}
