"use client";

import { useCallback, useState, type CSSProperties, type ReactNode } from "react";

import { ErrorState } from "@/components/ErrorState";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { muted } from "@/components/SimLeagueParts";
import { useLeagueLoad } from "@/components/SimLeagueHooks";
import { SimPersonLogo } from "@/components/SimTeamIdentity";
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
  RIM_WIDTH, RING_GAP, RING_WIDTH,
  SHEEN_ALPHA,
  WASH_ALPHA,
  cardLook,
  cardStylesFailed,
  hasAccent,
  metalStops,
  orderStyles,
  pickerStyles,
  proMark,
  saveFailureText,
  tileCaption,
  tileLabel,
  tileTappable,
  wornCard,
  type CardLook,
  type CardStyleOption,
  type CardStyleRef,
  type CardStylesResponse,
} from "@/lib/simCardStyles";
import { useRadioGroup } from "@/lib/useRadioGroup";

const RING_MASK: CSSProperties = {
  WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
  WebkitMaskComposite: "xor",
  mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
};

/** The metal of a style as a light-to-dark-to-light gradient (stops from the shared table of looks). */
function metalGradient(look: CardLook): string {
  const [hi, lo, hi2] = metalStops(look);
  return `linear-gradient(135deg, ${hi}, ${lo} 50%, ${hi2})`;
}

/**
 * The skin of a card style, drawn over the card's own surface (the glass stays): a light wash of the metal from one corner, one soft
 * sheen band for the shiny styles, a 3 point metal rim (a gradient border that follows the radius) and, for the two title styles, a second rim
 * inside it. Gradients only: no image, no animation. The parent must be `position: relative`; its content must sit above this
 * (`relative`). Mobile twin: CardSkin in SimCardStyleViews.tsx.
 */
export function CardSkin({ look, radius }: { look: CardLook; radius: string }) {
  const wash = `linear-gradient(135deg, color-mix(in srgb, ${look.base} ${Math.round(WASH_ALPHA * 100)}%, transparent), transparent 62%)`;
  const band = SHEEN_ALPHA[look.sheen];
  const sheen = band > 0 ? `, linear-gradient(115deg, transparent 36%, color-mix(in srgb, ${look.base} ${Math.round(band * 100)}%, transparent) 50%, transparent 64%)` : "";
  const fill: CSSProperties = { position: "absolute", inset: 0, borderRadius: radius };
  return (
    <span aria-hidden="true" data-testid="card-skin" data-style={look.id} style={{ ...fill, pointerEvents: "none", overflow: "hidden" }}>
      <span style={{ ...fill, backgroundImage: wash + sheen }} />
      <span style={{ ...fill, padding: RIM_WIDTH, background: metalGradient(look), ...RING_MASK }} />
      {look.rim === "double" ? (
        <span style={{ position: "absolute", inset: RIM_WIDTH + RING_WIDTH, borderRadius: `calc(${radius} - ${RIM_WIDTH + RING_WIDTH}px)`, padding: RING_WIDTH, background: metalGradient(look), ...RING_MASK }} />
      ) : null}
    </span>
  );
}

/** The card style as a small tag on a profile card ("Steel card"), with the normal gap under the line above. Nothing for the plain starter card or when there is none. */
export function CardNameTag({ card }: { card: CardStyleRef | null | undefined }) {
  return hasAccent(card) ? <span className="mt-2 flex"><Tag label={`${card!.name} card`} tone="neutral" /></span> : null;
}

/** A quiet accent around a team logo on a board row: a thin metal ring (a double ring for the title styles). No extra read: the answer carries it. */
export function CardRing({ card, children }: { card: CardStyleRef | null | undefined; children: ReactNode }) {
  if (!hasAccent(card)) return <>{children}</>;
  const look = cardLook(card!.id);
  let node: ReactNode = children;
  for (let i = 0; i < (look.rim === "double" ? 2 : 1); i += 1) {
    node = (
      <span className="inline-flex" style={{ padding: RING_WIDTH, borderRadius: "var(--radius-md)", background: metalGradient(look) }}>
        <span className="inline-flex" style={{ padding: RING_GAP, borderRadius: `calc(var(--radius-md) - ${RING_WIDTH}px)`, background: "var(--color-surface-primary)" }}>{node}</span>
      </span>
    );
  }
  return <span data-testid="card-ring" data-style={card!.id} className="inline-flex shrink-0">{node}</span>;
}

const corner: CSSProperties = { position: "absolute", top: 6, display: "inline-flex", alignItems: "center", justifyContent: "center" };

function Tile({ option, teamName, username, onPick, busy, radio }: { option: CardStyleOption; teamName: string; username?: string | null; onPick: (id: string) => void; busy: boolean; radio: { role: "radio"; "aria-checked": boolean; tabIndex: number } }) {
  const look = cardLook(option.id);
  const chosen = option.state === "chosen";
  const locked = option.state === "locked";
  const pro = proMark(option);
  // The tile in use: a gap, then an accent ring outside the rim. A locked tile shows the real style, faded.
  const outer: CSSProperties = { position: "relative", borderRadius: "var(--radius-md)", ...(chosen ? { boxShadow: "0 0 0 2px var(--color-surface-primary), 0 0 0 5px var(--color-accent)" } : null) };
  const face: CSSProperties = { position: "relative", height: 120, borderRadius: "var(--radius-md)", overflow: "hidden", backgroundColor: "var(--color-surface-secondary)", opacity: locked ? 0.5 : 1 };
  return (
    <button
      type="button"
      {...radio}
      aria-disabled={!tileTappable(option) && !chosen ? true : undefined}
      aria-label={tileLabel(option)}
      data-testid="card-style-tile"
      data-style={option.id}
      data-state={option.state}
      onClick={tileTappable(option) && !busy ? () => onPick(String(option.id)) : undefined}
      className="flex min-w-0 flex-col gap-2 text-left"
    >
      <span style={outer} className="block">
        <span style={face} className="flex flex-col items-center justify-center gap-2">
          <CardSkin look={look} radius="var(--radius-md)" />
          <span className="relative flex flex-col items-center gap-2">
            <SimPersonLogo name={teamName} username={username} size="row" />
            <span aria-hidden="true" className="block rounded-full" style={{ height: 6, width: 56, background: "var(--color-text-secondary)", opacity: 0.55 }} />
            <span aria-hidden="true" className="block rounded-full" style={{ height: 6, width: 32, background: "var(--color-text-secondary)", opacity: 0.35 }} />
          </span>
        </span>
        {pro ? <span style={{ ...corner, left: 6 }} data-testid="card-style-pro"><Tag label={pro} tone="warning" /></span> : null}
        {chosen ? (
          <span
            style={{ ...corner, right: 6, width: 24, height: 24, borderRadius: "var(--radius-pill)", background: "var(--color-accent-strong)", color: "var(--color-on-accent)" }}
            data-testid="card-style-check"
          >
            <Icon name="check" size="sm" />
          </span>
        ) : null}
        {locked ? (
          <span style={{ ...corner, right: 6, width: 24, height: 24, borderRadius: "var(--radius-pill)", background: "var(--color-surface-primary)", color: "var(--color-text-primary)" }} data-testid="card-style-lock">
            <Icon name="lock" size="sm" />
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-sm font-bold">{option.name}</span>
        <span className="text-caption" style={muted}>{tileCaption(option)}</span>
      </span>
    </button>
  );
}

function TileGroup({ shown, teamName, username, onPick, busy }: { shown: CardStyleOption[]; teamName: string; username?: string | null; onPick: (id: string) => void; busy: boolean }) {
  // Choosing saves to the server, so the arrows only move focus; Space or Enter chooses.
  const radios = useRadioGroup(shown.findIndex((o) => o.state === "chosen"), { selectOnMove: false });
  return (
    <div {...radios.group} aria-label={CARD_STYLE_TITLE} className="grid grid-cols-3 gap-3">
      {shown.map((o, i) => <Tile key={o.id} option={o} teamName={teamName} username={username} onPick={onPick} busy={busy} radio={radios.item(i)} />)}
    </div>
  );
}

/**
 * Your own card style: the styles you can wear and how to earn the rest. The server decides what is open; a tap only asks for it.
 * Hidden when the server says card styles are not there (table missing or the feature off); a failed read says so with Try again and
 * never reads as "nothing earned". Mobile twin: CardStylePicker in SimCardStyleViews.tsx.
 */
export function CardStylePicker({ teamName, username, onWorn }: { teamName: string; username?: string | null; onWorn?: (card: CardStyleRef) => void }) {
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
      if (out.ok && pickerStyles(out)) {
        setSaved(out);
        const worn = wornCard(out);
        if (worn) onWorn?.(worn);
      } else setError(saveFailureText(out));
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
  const raw = pickerStyles(saved ?? res.data);
  if (!raw) return null;
  const shown = orderStyles(raw);
  return (
    <section className="flex flex-col gap-3" data-testid="card-style-section" aria-label={CARD_STYLE_TITLE}>
      <SectionHeading note={CARD_STYLE_NOTE}>{CARD_STYLE_TITLE}</SectionHeading>
      <Surface>
        <TileGroup shown={shown} teamName={teamName} username={username} onPick={pick} busy={busy} />
        {error ? <p role="alert" className="mt-3 text-sm" style={muted}>{error}</p> : null}
      </Surface>
    </section>
  );
}
