"use client";

import { useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PositionBadge } from "@/components/PositionBadge";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { Chip } from "@/components/ui/Chip";
import { LetterGrade } from "@/components/ui/LetterGrade";
import { ListRow } from "@/components/ui/ListRow";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { api } from "@/lib/api";
import { simErrorText } from "@/lib/simErrorText";
import {
  REPORT_DONE,
  REPORT_REASON_LABELS,
  REPORT_REASON_ORDER,
  canReportRow,
  leagueReasonMessage,
  playerStatusText,
  recordText,
  type LeaguePlayer,
  type LeagueStanding,
} from "@/lib/simLeagues";

export const muted = { color: "var(--color-text-secondary)" } as const;

/** A seat an AI GM holds: a dashed circle in the crest's place (no team to draw) and an "AI GM" tag. */
export function AiSeatMark() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center text-caption font-bold"
      style={{ width: 28, height: 28, borderRadius: "var(--radius-pill)", border: "1px dashed var(--color-border-strong)", color: "var(--color-text-secondary)" }}
    >
      AI
    </span>
  );
}

/** One player: photo, name, position, team, a status tag when out or on a bye, and the letter grade. Never a hidden value. */
export function LeaguePlayerRow({ player, trailing, subtitle, onPress }: { player: LeaguePlayer; trailing?: ReactNode; subtitle?: string; onPress?: () => void }) {
  const status = playerStatusText(player);
  const sub = subtitle ?? player.team;
  return (
    <ListRow
      avatar={<PlayerAvatar playerId={null} name={player.name} position={player.pos} team={player.team} size={36} />}
      title={player.name}
      titleExtra={<PositionBadge position={player.pos} />}
      subtitle={status ? `${sub} · ${status}` : sub}
      trailing={
        <span className="flex items-center gap-2">
          {status ? <Tag label={status} tone={player.status === "out" ? "caution" : "neutral"} /> : null}
          <LetterGrade grade={player} />
          {trailing}
        </span>
      }
      chevron={false}
      onPress={onPress}
      ariaLabel={`${player.name}, ${player.pos}, ${sub}`}
    />
  );
}

/** The table: rank, team logo and name, record. Another person's row carries a small Report control; an AI team and you never do. */
export function LeagueStandings({ rows, onReport, limit }: { rows: LeagueStanding[]; onReport?: (row: LeagueStanding) => void; limit?: number }) {
  const shown = limit ? rows.slice(0, limit) : rows;
  return (
    <Surface padding="none">
      {shown.map((row) => (
        <ListRow
          key={row.team_id}
          avatar={<SimTeamLogo name={row.name} size="row" />}
          title={`${row.rank}. ${row.name}`}
          subtitle={row.is_you ? "You" : undefined}
          trailing={
            <span className="flex items-center gap-2">
              <span className="text-sm font-bold tabular-nums">{recordText(row)}</span>
              {onReport && canReportRow(row) ? (
                <Button variant="ghost" size="sm" aria-label={`Report the name ${row.name}`} onClick={() => onReport(row)}>
                  Report
                </Button>
              ) : null}
            </span>
          }
          chevron={false}
        />
      ))}
    </Surface>
  );
}

/** Report another person's team name: pick a reason, send, and a clear confirmation. The reporter stops seeing the name at once. */
export function ReportNameSheet({ leagueId, row, onClose, onSent }: { leagueId: string; row: LeagueStanding | null; onClose: () => void; onSent: (teamId: string) => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const close = () => {
    setReason("");
    setError("");
    setDone(false);
    onClose();
  };
  const send = async () => {
    if (!row || !reason || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.reportLeagueName(leagueId, row.team_id, reason);
      if (res.ok) {
        setDone(true);
        onSent(row.team_id);
      } else setError(leagueReasonMessage(res.reason, res.message));
    } catch (e) {
      setError(simErrorText(e, "Could not send the report. Try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={row !== null}
      onClose={close}
      title="Report team name"
      description={row ? `Why is "${row.name}" a problem?` : undefined}
      size="sm"
      footer={
        done ? (
          <Button fullWidth onClick={close}>Done</Button>
        ) : (
          <Button fullWidth loading={busy} disabled={!reason} disabledReason="Pick a reason first." onClick={send}>Send report</Button>
        )
      }
    >
      {done ? (
        <p className="text-sm" role="status">{REPORT_DONE}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Reason">
            {REPORT_REASON_ORDER.map((key) => (
              <Chip key={key} selected={reason === key} onPress={() => setReason(key)}>
                {REPORT_REASON_LABELS[key]}
              </Chip>
            ))}
          </div>
          {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
        </div>
      )}
    </Sheet>
  );
}
