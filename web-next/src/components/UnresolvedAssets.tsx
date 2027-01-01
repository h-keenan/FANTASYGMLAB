"use client";

import { Button } from "@/components/Button";
import { unresolvedName, unresolvedSideLabel, type UnresolvedAsset } from "@/lib/tradeUnresolved";

/**
 * The players or picks the Trade Analyzer could not find, by name, each with its own Remove. App twin: components/UnresolvedAssets.tsx.
 */
export function UnresolvedAssets({ assets, onRemove }: { assets: UnresolvedAsset[]; onRemove: (asset: UnresolvedAsset) => void }) {
  if (assets.length === 0) return null;
  return (
    <ul className="glass-surface flex flex-col" data-testid="unresolved-assets">
      {assets.map((asset, index) => (
        <li
          key={`${asset.side}:${asset.kind}:${asset.id}`}
          className="flex items-center justify-between gap-3 px-4 py-2"
          style={index === 0 ? undefined : { borderTop: "var(--border-width-default) solid var(--color-border)" }}
        >
          <span className="flex min-w-0 flex-col">
            <span className="text-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>
              {unresolvedName(asset)}
            </span>
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {unresolvedSideLabel(asset.side)}
            </span>
          </span>
          <Button variant="secondary" size="sm" aria-label={`Remove ${unresolvedName(asset)}`} onClick={() => onRemove(asset)}>
            Remove
          </Button>
        </li>
      ))}
    </ul>
  );
}
