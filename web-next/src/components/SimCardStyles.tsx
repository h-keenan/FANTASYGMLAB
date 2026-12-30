"use client";

import { useCallback, useState, type CSSProperties, type ReactNode } from "react";

import { ErrorState } from "@/components/ErrorState";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { muted } from "@/components/SimLeagueParts";
import { useLeagueLoad } from "@/components/SimLeagueHooks";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { Icon } from "@/components/ui/Icon";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { api } from "@/lib/api";
import { simErrorText } from "@/lib/simErrorText";
import {
  CARD_STYLE_LOAD_ERROR,
  CARD_STYLE_NOTE,
  CARD_STYLE_SAVE_ERROR,
  CARD_STYLE_TITLE,
  cardLook,
  cardStylesFailed,
  hasAccent,
  pickerStyles,
  saveFailureText,
  tileCaption,
  tileLabel,
  tileMark,
  tileTappable,
  type CardLook,
  type CardStyleOption,
  type CardStyleRef,
  type CardStylesResponse,
} from "@/lib/simCardStyles";

/** The rim colour of a style: its base mixed with the text colour, so the frame reads on light and dark surfaces alike. */
function rimOf(look: CardLook): string {
  return `color-mix(in srgb, ${look.base} 70%, var(--color-text-primary))`;
}

/**
 * The look of a card style as CSS: a rim (a double rim for the two title styles), a light wash of the style colour from one corner and,
 * for foil and diamond, one soft sheen. Gradients only: no image, no animation. The text on the card keeps the theme's own colours.
 * Mobile twin: cardFrameStyle in SimCardStyleViews.tsx.
 */
export function cardFrameStyle(look: CardLook): CSSProperties {
  const rim = rimOf(look);
  const ring = look.rim === "double" ? `inset 0 0 0 2px ${rim}, inset 0 0 0 5px var(--color-surface-primary), inset 0 0 0 7px ${rim}` : `inset 0 0 0 2px ${rim}`;
  const wash = `linear-gradient(135deg, color-mix(in srgb, ${look.base} 24%, transparent), transparent 62%)`;
  const sheen = look.sheen ? `, linear-gradient(115deg, transparent 38%, color-mix(in srgb, ${look.base} 20%, transparent) 50%, transparent 62%)` : "";
  return { boxShadow: ring, backgroundImage: wash + sheen };
}

/** The card style as a small tag on a profile card ("Steel card"). Nothing for the plain starter card or when there is none. */
export function CardNameTag({ card }: { card: CardStyleRef | null | undefined }) {
  return hasAccent(card) ? <Tag label={`${card!.name} card`} tone="neutral" /> : null;
}

/** A quiet accent around a team logo on a board row: a thin rim in the style colour. No rim for the plain card (and no extra read: the answer carries it). */
export function CardRing({ card, children }: { card: CardStyleRef | null | undefined; children: ReactNode }) {
  if (!hasAccent(card)) return <>{children}</>;
  return (
    <span
      data-testid="card-ring"
      data-style={card!.id}
      className="inline-flex shrink-0"
      style={{ padding: 2, borderRadius: "var(--radius-md)", boxShadow: `0 0 0 2px ${rimOf(cardLook(card!.id))}` }}
    >
      {children}
    </span>
  );
}

function Tile({ option, teamName, onPick, busy }: { option: CardStyleOption; teamName: string; onPick: (id: string) => void; busy: boolean }) {
  const look = cardLook(option.id);
  const chosen = option.state === "chosen";
  const locked = option.state === "locked";
  const mark = tileMark(option);
  const base: CSSProperties = { backgroundColor: "var(--color-surface-secondary)", borderRadius: "var(--radius-md)" };
  // A locked tile is a dashed outline (a shape, not only a dimmer colour); an open one wears its style.
  const face: CSSProperties = locked
    ? { ...base, border: "2px dashed var(--color-border-strong)", opacity: 0.72 }
    : { ...base, ...cardFrameStyle(look), border: "2px solid transparent" };
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      aria-disabled={!tileTappable(option) && !chosen ? true : undefined}
      aria-label={tileLabel(option)}
      data-testid="card-style-tile"
      data-style={option.id}
      data-state={option.state}
      onClick={tileTappable(option) && !busy ? () => onPick(String(option.id)) : undefined}
      className="flex min-w-0 flex-col gap-2 text-left"
    >
      <span className="flex flex-col items-center gap-2 py-3" style={face}>
        <SimTeamLogo name={teamName} size="row" />
        <span aria-hidden="true" className="block h-1 w-3/5 rounded-full" style={{ background: "var(--color-text-secondary)", opacity: 0.55 }} />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-sm font-bold">{option.name}</span>
        <span className="text-caption" style={muted}>{tileCaption(option)}</span>
        {mark ? (
          <span className="inline-flex items-center gap-1 text-caption font-bold" style={chosen ? undefined : muted} data-testid="card-style-mark">
            {chosen ? <Icon name="check" size="sm" /> : null}
            {mark}
          </span>
        ) : null}
      </span>
    </button>
  );
}

/**
 * Your own card style: the styles you can wear and how to earn the rest. The server decides what is open; a tap only asks for it.
 * Hidden when the server says card styles are not there (table missing or the feature off); a failed read says so with Try again and
 * never reads as "nothing earned". Mobile twin: CardStylePicker in SimCardStyleViews.tsx.
 */
export function CardStylePicker({ teamName }: { teamName: string }) {
  const res = useLeagueLoad<CardStylesResponse>(useCallback(() => api.getCardStyles(), []), () => null, CARD_STYLE_LOAD_ERROR, "card-styles");
  const [saved, setSaved] = useState<CardStylesResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pick = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const out = await api.setCardStyle(id);
      if (out.ok && pickerStyles(out)) setSaved(out);
      else setError(saveFailureText(out));
    } catch (e) {
      setError(simErrorText(e, CARD_STYLE_SAVE_ERROR));
    } finally {
      setBusy(false);
    }
  };
  if (res.state === "off") return null;
  if (res.state === "loading") return <SkeletonCard lines={3} />;
  if (res.state === "error" || !res.data) return <ErrorState compact message={res.error || CARD_STYLE_LOAD_ERROR} onRetry={res.reload} />;
  if (cardStylesFailed(res.data)) return <ErrorState compact message={res.data.message || CARD_STYLE_LOAD_ERROR} onRetry={res.reload} />;
  const shown = pickerStyles(saved ?? res.data);
  if (!shown) return null;
  return (
    <section className="flex flex-col gap-3" data-testid="card-style-section" aria-label={CARD_STYLE_TITLE}>
      <SectionHeading note={CARD_STYLE_NOTE}>{CARD_STYLE_TITLE}</SectionHeading>
      <Surface>
        <div role="radiogroup" aria-label={CARD_STYLE_TITLE} className="grid grid-cols-3 gap-3">
          {shown.map((o) => <Tile key={o.id} option={o} teamName={teamName} onPick={pick} busy={busy} />)}
        </div>
        {error ? <p role="alert" className="mt-3 text-sm" style={muted}>{error}</p> : null}
      </Surface>
    </section>
  );
}
