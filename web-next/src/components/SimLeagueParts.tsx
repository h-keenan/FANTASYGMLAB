"use client";

import { Fragment, useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { Chip } from "@/components/ui/Chip";
import { LetterGrade } from "@/components/ui/LetterGrade";
import { ListRow } from "@/components/ui/ListRow";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { api } from "@/lib/api";
import { simErrorText } from "@/lib/simErrorText";
import { USERNAME_COPY, subtitleWith } from "@/lib/simUsername";
import {
  REPORT_DONE,
  REPORT_OPEN,
  REPORT_PICK_TEAM,
  REPORT_REASON_LABELS,
  REPORT_REASON_ORDER,
  canReportRow,
  leagueHeadshotId,
  leagueReasonMessage,
  playerStatusText,
  recordText,
  twistOf,
  type LeaguePlayer,
  type LeagueStanding,
  type LeagueTwist,
} from "@/lib/simLeagues";
import { metaPartsFromLine } from "@/lib/playerMetaFit";
import { AVATAR_BASE_SIZE, PLAYER_ROW_TIER } from "@/lib/playerAnatomy";

export const muted = { color: "var(--color-text-secondary)" } as const;

/** The season twist of a ranked league: its name and the one sentence of what changes. Nothing is drawn when the server sent none. */
export function TwistLine({ twist, tagged = false }: { twist?: LeagueTwist | null; tagged?: boolean }) {
  const t = twistOf(twist);
  if (!t) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="twist-line">
      {tagged ? <Tag label={t.name} tone="accent" /> : null}
      <p className="text-sm" style={muted}>{tagged ? t.text : <><span className="font-semibold">{t.name}.</span> {t.text}</>}</p>
    </div>
  );
}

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

/** A Sim league player's photo (initials when there is none). League pages use this so a player looks the same in every list. */
export function LeaguePlayerPhoto({ player }: { player: LeaguePlayer }) {
  return <PlayerAvatar playerId={leagueHeadshotId(player)} name={player.name} position={player.pos} team={player.team} size={AVATAR_BASE_SIZE[PLAYER_ROW_TIER]} />;
}

/** One player: photo, name, position, team, a status tag when out or on a bye, and the letter grade. Never a hidden value. */
export function LeaguePlayerRow({ player, trailing, subtitle, onPress }: { player: LeaguePlayer; trailing?: ReactNode; subtitle?: string; onPress?: () => void }) {
  const status = playerStatusText(player);
  const sub = subtitle ?? player.team;
  return (
    <ListRow
      avatar={<LeaguePlayerPhoto player={player} />}
      title={player.name}
      metaParts={metaPartsFromLine(player.pos, sub)}
      trailing={
        <span className="flex items-center gap-2">
          {status ? <Tag label={status} tone={player.status === "out" ? "caution" : "neutral"} /> : null}
          <LetterGrade grade={player} />
          {trailing}
        </span>
      }
      chevron={false}
      onPress={onPress}
      ariaLabel={[player.name, player.pos, sub, status].filter(Boolean).join(", ")}
    />
  );
}

/** A dashed line across a list with a small label on it: the cut line of a Gauntlet pool table or night board ("Top 2 advance"). */
export function CutLine({ label, testId = "cut-line" }: { label: string; testId?: string }) {
  return (
    <div role="separator" aria-label={label} data-testid={testId} className="flex items-center gap-2 py-2 pr-3">
      <span aria-hidden className="min-w-0 flex-1" style={{ borderTop: "1px dashed var(--color-accent)" }} />
      <Tag label={label} tone="accent" />
    </div>
  );
}

/** A row the reader owns: a soft accent wash so it is findable at a glance (used by the Gauntlet tables, with the "You" text kept for screen readers). */
export function YouWash({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? <div data-testid="you-row" style={{ background: "var(--color-accent-soft)" }}>{children}</div> : <>{children}</>;
}

/**
 * The table: rank, team logo and name, record. One quiet button under it reports another person's team name (never an AI team or yours).
 * A Gauntlet pool passes `advanceAfter` (a dashed "Top 2 advance" line under that rank) and `highlightYou`.
 */
export function LeagueStandings({ rows, onReport, advanceAfter, advanceLabel, highlightYou = false }: { rows: LeagueStanding[]; onReport?: () => void; advanceAfter?: number; advanceLabel?: string; highlightYou?: boolean }) {
  return (
    <>
    <Surface padding="none">
      {rows.map((row) => (
        <Fragment key={row.team_id}>
          <YouWash on={highlightYou && row.is_you}>
            <ListRow
              avatar={<SimTeamLogo name={row.name} seat={row.team_id} size="row" />}
              title={`${row.rank}. ${row.name}`}
              subtitle={subtitleWith(row.username, row.is_you ? "You" : undefined)}
              trailing={<span className="whitespace-nowrap text-sm font-bold tabular-nums">{recordText(row)}</span>}
              chevron={false}
            />
          </YouWash>
          {advanceAfter && advanceLabel && row.rank === advanceAfter ? <CutLine label={advanceLabel} /> : null}
        </Fragment>
      ))}
    </Surface>
    {onReport && rows.some(canReportRow) ? <Button variant="ghost" size="sm" onClick={onReport}>{REPORT_OPEN}</Button> : null}
    </>
  );
}

/** The reasons a team name can be reported for, one tap to pick (the same list in every report sheet). */
export function ReportReasonChips({ reason, onPick }: { reason: string; onPick: (key: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Reason">
      {REPORT_REASON_ORDER.map((key) => (
        <Chip key={key} selected={reason === key} onPress={() => onPick(key)}>
          {REPORT_REASON_LABELS[key]}
        </Chip>
      ))}
    </div>
  );
}

/** Report another person's team name: pick the team, then a reason, send, and a clear confirmation. The reporter stops seeing the name at once. */
export function ReportNameSheet({ leagueId, rows, open, onClose, onSent }: { leagueId: string; rows: LeagueStanding[]; open: boolean; onClose: () => void; onSent: (teamId: string) => void }) {
  const [row, setRow] = useState<LeagueStanding | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [what, setWhat] = useState<"team" | "username">("team");
  const close = () => {
    setRow(null);
    setWhat("team");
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
      const res = what === "username" && row.username ? await api.reportUsername({ league_id: leagueId, team_id: row.team_id }, reason) : await api.reportLeagueName(leagueId, row.team_id, reason);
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
      open={open}
      onClose={close}
      title={what === "username" && row?.username ? USERNAME_COPY.reportAction : REPORT_OPEN}
      description={row ? `Why is "${row.name}" a problem?` : REPORT_PICK_TEAM}
      size="sm"
      footer={
        done ? (
          <Button fullWidth onClick={close}>Done</Button>
        ) : !row ? undefined : (
          <Button fullWidth loading={busy} disabled={!reason} disabledReason="Pick a reason first." onClick={send}>Send report</Button>
        )
      }
    >
      {done ? (
        <p className="text-sm" role="status">{REPORT_DONE}</p>
      ) : !row ? (
        <Surface padding="none">
          {rows.filter(canReportRow).map((r) => (
            <ListRow key={r.team_id} avatar={<SimTeamLogo name={r.name} seat={r.team_id} size="row" />} title={r.name} onPress={() => setRow(r)} />
          ))}
        </Surface>
      ) : (
        <div className="flex flex-col gap-3">
          {row.username && row.username !== "Player" ? <ReportWhat what={what} onPick={setWhat} /> : null}
          <ReportReasonChips reason={reason} onPick={setReason} />
          {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
        </div>
      )}
    </Sheet>
  );
}

/** Team name or username: which of the two this report is about (only when the person has a username). */
export function ReportWhat({ what, onPick }: { what: "team" | "username"; onPick: (next: "team" | "username") => void }) {
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={USERNAME_COPY.reportWhat}>
      <span className="text-sm" style={muted}>{USERNAME_COPY.reportWhat}</span>
      <div className="flex flex-wrap gap-2">
        <Chip selected={what === "team"} onPress={() => onPick("team")}>{USERNAME_COPY.reportTeam}</Chip>
        <Chip selected={what === "username"} onPress={() => onPick("username")}>{USERNAME_COPY.reportUsername}</Chip>
      </div>
    </div>
  );
}
