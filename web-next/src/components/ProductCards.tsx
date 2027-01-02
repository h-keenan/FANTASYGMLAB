"use client";

import { ProductTile, productColorVar } from "@/components/ProductTile";
import { Icon } from "@/components/ui/Icon";
import { useRadioGroup } from "@/lib/useRadioGroup";
import type { ProductCard } from "@/lib/headerMenu";

/**
 * The product cards at the top of the header menu: one choice of the group (the shared useRadioGroup, so a screen reader hears "Football, radio button,
 * selected, 1 of 2"), arrow keys move the choice, Home and End jump (same keys as the shared SegmentedControl). Each card is a product tile, the name and one short line, with a check
 * on the one showing; every card is at least 44px tall. Mobile twin: the product cards in mobile/src/components/PlaceSwitcherSheet.tsx.
 */
export function ProductCards({ cards, activeKey, onChoose }: { cards: ProductCard[]; activeKey: string; onChoose: (card: ProductCard) => void }) {
  const found = cards.findIndex((c) => c.key === activeKey);
  const index = Math.max(0, found);
  const radios = useRadioGroup(index);
  return (
    <div {...radios.group} aria-label="Product" data-testid="menu-side" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cards.length}, minmax(0, 1fr))` }}>
      {cards.map((card, i) => {
        const selected = i === index;
        const color = productColorVar(card.product);
        return (
          <button
            key={card.key}
            type="button"
            {...radios.item(i)}
            aria-label={`${card.name}, ${card.line}`}
            data-testid={`product-card-${card.key}`}
            onClick={() => onChoose(card)}
            className="relative flex min-h-11 min-w-0 flex-col items-start gap-2 p-3 text-left"
            style={{
              borderRadius: "var(--radius-md)",
              background: selected ? `color-mix(in srgb, ${color} 14%, var(--color-surface-secondary))` : "var(--color-surface-secondary)",
              boxShadow: selected ? `inset 0 0 0 2px ${color}` : "inset 0 0 0 1px var(--color-border)",
            }}
          >
            <ProductTile product={card.product} />
            {selected ? (
              <span aria-hidden="true" className="absolute right-3 top-3" style={{ color }}>
                <Icon name="check" size="sm" />
              </span>
            ) : null}
            <span className="flex min-w-0 flex-col">
              <span className="text-body font-extrabold" style={{ color: "var(--color-text-primary)" }}>
                {card.name}
              </span>
              <span className="text-caption" style={{ color: "var(--color-text-secondary)" }}>
                {card.line}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
