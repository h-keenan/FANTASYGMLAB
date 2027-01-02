import { useId, useMemo } from "react";

import { crestArt, crestLabel, type CrestKind } from "@/lib/simCrest";

/**
 * The one crest: a team is a shield, a league a rounded square, a person a circle, each one solid colour from the shared palette with
 * white initials (lib/simCrest.ts). `seed` picks the colour (defaults to `name`); `label` makes it its own image for screen readers,
 * otherwise it is decorative because the name is printed beside it. Mobile twin: mobile/src/components/Crest.tsx.
 */
export function Crest({ kind, name, seed, size = 32, label = false }: { kind: CrestKind; name?: string | null; seed?: string | null; size?: number; label?: boolean }) {
  const clipId = useId();
  const art = useMemo(() => crestArt(kind, seed ?? name, name, size), [kind, seed, name, size]);
  return (
    <svg
      style={{ width: size, height: size }}
      viewBox={art.viewBox}
      role={label ? "img" : undefined}
      aria-label={label ? crestLabel(kind, name) : undefined}
      aria-hidden={label ? undefined : true}
      focusable={false}
      className="shrink-0"
      data-testid={`crest-${kind}`}
      data-crest-kind={kind}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={art.outline} />
        </clipPath>
      </defs>
      <path d={art.outline} fill={art.fill} />
      <path d={art.outline} fill="none" stroke="#fff" strokeOpacity={art.rimOpacity} strokeWidth={art.rimWidth} clipPath={`url(#${clipId})`} />
      <text x={art.textX} y={art.textY} textAnchor="middle" fontSize={art.fontSize} fontWeight={800} letterSpacing={-0.5} fontFamily="system-ui, sans-serif" fill={art.ink}>
        {art.text}
      </text>
    </svg>
  );
}
