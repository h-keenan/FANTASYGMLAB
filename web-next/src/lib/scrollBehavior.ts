/**
 * Scroll behavior that respects prefers-reduced-motion: "smooth" normally, "auto" (an instant jump) when the
 * visitor asked for reduced motion. Every programmatic smooth scroll goes through this so none ignore the setting.
 */
export function motionSafeScrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "smooth";
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
