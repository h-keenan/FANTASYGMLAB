"use client";

import { useState } from "react";

import { positionColorVar } from "@/lib/playerPresentation";

/**
 * The avatar slot for a college prospect: his school's logo in a ring tinted by his position. We store no player photo for
 * prospects, so it is never a face; with no logo (or one that fails to load) it is a neutral shield, never a wrong picture.
 * Mobile twin: components/ProspectAvatar.tsx.
 */
export function ProspectAvatar({ logo, position, size = 44, name }: { logo?: string | null; position: string; size?: number; name?: string }) {
  const [failed, setFailed] = useState(false);
  const ring = positionColorVar(position) ? `var(${positionColorVar(position)})` : "var(--color-border)";
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden"
      style={{ width: size, height: size, borderRadius: 9999, border: `2px solid ${ring}`, background: "var(--glass-nested-bg, rgba(255,255,255,0.06))" }}
      data-testid="prospect-avatar"
      data-avatar-kind={logo && !failed ? "logo" : "shield"}
    >
      {logo && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt={name ? `${name} school logo` : ""} width={size} height={size} loading="lazy" onError={() => setFailed(true)} style={{ width: "70%", height: "70%", objectFit: "contain" }} />
      ) : (
        <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ color: ring, opacity: 0.85 }}>
          <path d="M12 2.5l8 3v6.2c0 4.7-3.2 8.6-8 9.8-4.8-1.2-8-5.1-8-9.8V5.5l8-3z" />
        </svg>
      )}
    </span>
  );
}
