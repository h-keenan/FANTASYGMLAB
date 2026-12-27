"use client";

import Link from "next/link";
import { useState } from "react";

import { PlayerAvatar } from "@/components/PlayerAvatar";
import { ActionRow, Chevron, DeskList, IdeaRow, LeagueRow, PlayersOnNow } from "@/components/desk/DeskParts";
import { Sheet } from "@/components/ui/Sheet";
import type { DeskPanel } from "@/lib/deskPanels";
import { leagueHomePath } from "@/lib/leaguePlatform";
import { leagueSegmentHref, LEARN_PATH } from "@/lib/retiredRoutes";

import "./desk.css";

interface Deeper {
  title: string;
  text: string;
  href: string;
  cta: string;
  playerId?: string;
}

const ROUTE_SEGMENT = { matchup: "matchup", waivers: "waivers", trade_hub: "trade-hub" } as const;

function DeeperButton({ title, sub, playerId, onOpen }: { title: string; sub: string; playerId?: string; onOpen: () => void }) {
  return (
    <button type="button" className="desk-row" onClick={onOpen}>
      {playerId ? <PlayerAvatar playerId={playerId} size={40} /> : null}
      <span className="desk-row-main">
        <span className="desk-row-title">{title}</span>
        <span className="desk-row-sub">{sub}</span>
      </span>
      <Chevron />
    </button>
  );
}

/**
 * A panel's rows in the shared Sheet (bottom sheet on a phone, dialog on desktop). A row may go one level deeper inside the same
 * sheet, with Back and Done, and that level links to the full page. Browser back, focus return and Escape come from the Sheet.
 */
export function DeskPanelSheet({ panel, onClose, onRetry }: { panel: DeskPanel | null; onClose: () => void; onRetry?: () => void }) {
  const [deeper, setDeeper] = useState<Deeper | null>(null);
  const close = () => {
    setDeeper(null);
    onClose();
  };
  const d = panel?.detail;
  let body: React.ReactNode = null;
  if (deeper) {
    body = (
      <div className="desk-deeper" data-testid="desk-deeper">
        <p className="desk-deeper-text">{deeper.text}</p>
        <Link className="desk-cta" href={deeper.href} onClick={close}>
          {deeper.cta}
        </Link>
        <div className="desk-deeper-bar">
          <button type="button" className="desk-retry" onClick={() => setDeeper(null)}>
            Back
          </button>
          <button type="button" className="desk-retry" onClick={close}>
            Done
          </button>
        </div>
      </div>
    );
  } else if (d) {
    switch (d.kind) {
      case "leagues":
        body = (
          <DeskList>
            {d.rows.map((r) => (
              <LeagueRow key={r.leagueId} row={r} onRetry={onRetry} />
            ))}
          </DeskList>
        );
        break;
      case "actions":
        body = (
          <DeskList>
            {d.rows.map((a) => (
              <DeeperButton
                key={a.id}
                title={a.headline}
                sub={a.leagueName}
                playerId={a.playerId || undefined}
                onOpen={() => setDeeper({ title: a.headline, text: a.why || a.headline, href: leagueSegmentHref(ROUTE_SEGMENT[a.route], a.leagueId, a.leagueName), cta: `Open in ${a.leagueName}`, playerId: a.playerId })}
              />
            ))}
          </DeskList>
        );
        break;
      case "players":
        body = <PlayersOnNow players={d.rows} />;
        break;
      case "trades":
      case "waivers":
      case "news":
        body = (
          <DeskList>
            {d.rows.map((i) => (
              <IdeaRow key={i.id} item={i} segment={d.kind === "trades" ? "trade-hub" : d.kind === "waivers" ? "waivers" : "dashboard"} />
            ))}
          </DeskList>
        );
        break;
      case "score":
        body = (
          <DeskList>
            <Link className="desk-row" href={leagueHomePath(d.score.leagueId, d.score.leagueName)}>
              <span className="desk-row-main">
                <span className="desk-row-title">{d.score.numbers}</span>
                <span className="desk-row-sub">{d.score.leagueName}</span>
              </span>
              <Chevron />
            </Link>
          </DeskList>
        );
        break;
      case "todo":
        body = (
          <DeskList>
            {d.rows.map((t) => (
              <DeeperButton
                key={t.key}
                title={t.title}
                sub={t.done ? "Done" : t.why}
                playerId={t.playerId || undefined}
                onOpen={() => setDeeper({ title: t.title, text: t.why, href: leagueSegmentHref(ROUTE_SEGMENT[t.route], t.leagueId, t.leagueName), cta: `Open in ${t.leagueName}` })}
              />
            ))}
          </DeskList>
        );
        break;
      case "learn":
        body = (
          <div className="desk-deeper">
            <p className="desk-row-title">{d.item.title}</p>
            <p className="desk-deeper-text">{d.item.body}</p>
            <Link className="desk-cta" href={LEARN_PATH} onClick={close}>
              See all lessons
            </Link>
          </div>
        );
        break;
    }
  }
  return (
    <Sheet open={panel !== null} onClose={close} title={deeper ? deeper.title : (panel?.title ?? "")} size="md" testId="desk-sheet" className="desk-sheet">
      {body}
    </Sheet>
  );
}
