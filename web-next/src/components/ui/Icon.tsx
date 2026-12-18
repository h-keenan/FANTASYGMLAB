import { ICON_GRID, ICON_STROKE_WIDTH, iconA11y, resolveIconSize, type IconPx, type IconSize } from "@/lib/iconNames";
import type { IconName } from "@/lib/iconNames";
import { ICON_PATHS } from "@/lib/iconPaths";

/**
 * THE generic UI icon (chevrons, close, check, ...). Inline SVG from the shared 24-grid path table (lib/iconPaths.ts, byte-identical
 * with the app), tinted by `currentColor` so the parent's text color token drives it. Decorative (aria-hidden) unless `aria-label` is
 * passed; when the icon is the only content of a button or link, name the control instead. Twin: mobile/src/components/Icon.tsx.
 */
export type IconProps = {
  name: IconName;
  /** sm 16 / md 20 / lg 24 (or the matching pixel token). */
  size?: IconSize | IconPx;
  "aria-label"?: string;
  className?: string;
};

export function Icon({ name, size, "aria-label": ariaLabel, className }: IconProps) {
  const px = resolveIconSize(size);
  const a11y = iconA11y(ariaLabel);
  const elements = ICON_PATHS[name];
  return (
    <svg
      width={px}
      height={px}
      viewBox={`0 0 ${ICON_GRID} ${ICON_GRID}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      data-icon={name}
      style={{ display: "inline-block", flexShrink: 0, verticalAlign: "middle" }}
      {...(a11y.hidden ? { "aria-hidden": true, focusable: "false" } : { role: "img", "aria-label": a11y.label })}
    >
      {elements.map((e, i) => {
        const paint = e.filled ? { fill: "currentColor", stroke: "none" } : {};
        return e.tag === "circle" ? <circle key={i} {...e.attrs} {...paint} /> : <path key={i} {...e.attrs} {...paint} />;
      })}
    </svg>
  );
}
