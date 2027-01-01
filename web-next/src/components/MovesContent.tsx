"use client";

import { EmptyState } from "@/components/EmptyState";
import { PageTitle } from "@/components/PageTitle";
import { PlaceCrest } from "@/components/PlaceCrest";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { ButtonLink } from "@/components/Button";
import { Icon } from "@/components/ui/Icon";
import { ListRow, Surface } from "@/components/ui/kit";
import { PageStatusLine } from "@/components/ui/PageStatusLine";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { LargeTitle, SectionTitle } from "@/components/ui/TitleKit";
import { moveHref } from "@/lib/deskMoveLinks";
import type { DeskMove, DeskMoves } from "@/lib/deskTypes";
import { kickoffText, moveKindWord, movePlayer } from "@/lib/deskView";

/** The words around the list, decided from the read (twin of the app's MovesScreen message and notes). */
export interface MovesNotes {
  /** Nothing to list: the server's own line, or a plain one. Null when there are moves. */
  empty: string | null;
  doneUnknown: boolean;
  missingLeagues: string[];
  proLocked: boolean;
}

export function movesNotes(moves: DeskMoves | null, list: ReadonlyArray<DeskMove>, missing: boolean): MovesNotes {
  const empty = !moves ? (missing ? "No moves to show right now." : null) : moves.state === "moves" && list.length ? null : moves.message || "Nothing needs you right now.";
  return {
    empty,
    doneUnknown: moves?.done_available === false,
    missingLeagues: (moves?.missing_leagues ?? []).map((m) => m.league_name ?? "").filter(Boolean),
    proLocked: Boolean(moves?.locked_kinds?.length) && moves?.state !== "unavailable",
  };
}

/**
 * MOVES: the ranked list across every league, with a check-off (web twin of the app's MovesScreen). Read-only advice: checking a move
 * off only marks it done here and never changes a league. Each row opens the league's own page for that move (Matchup, Waivers or
 * Trade Hub). The server decides what a Free account sees (modules/desk_moves); this page follows what it sends.
 */
export function MovesContent({
  moves,
  list,
  missing,
  refreshFailed,
  saveFailed,
  onRefresh,
  onToggle,
  now,
}: {
  moves: DeskMoves | null;
  list: ReadonlyArray<DeskMove>;
  missing: boolean;
  refreshFailed: boolean;
  saveFailed: boolean;
  onRefresh: () => void;
  onToggle: (move: DeskMove) => void;
  now: number;
}) {
  const notes = movesNotes(moves, list, missing);
  const todo = list.filter((m) => !m.done);
  const done = list.filter((m) => m.done);
  const title = todo.length && !notes.doneUnknown ? `${todo.length} ${todo.length === 1 ? "move" : "moves"} to make` : "Moves";
  const canCheck = !notes.doneUnknown;
  return (
    <main className="page-shell page-shell-app" data-testid="moves-page">
      <PageTitle page="Moves" hideHeading />
      {/* Title and refresh share one row: no lone icon floating on an empty line under the title. */}
      <div className="flex items-center justify-between gap-2" data-testid="moves-title-row">
        <LargeTitle>{title}</LargeTitle>
        <div className="shrink-0">
          <PageStatusLine onRefresh={onRefresh} refreshLabel="Refresh moves" />
        </div>
      </div>
      {refreshFailed ? <RefreshFailedStrip onRetry={onRefresh} /> : null}
      {saveFailed ? <Note role="alert">That did not save. Try again.</Note> : null}
      {notes.doneUnknown ? <Note>Your checked-off moves could not be loaded, so some may show as open. Try again in a moment.</Note> : null}
      {notes.empty ? <EmptyState title={notes.empty} topic="today" /> : null}
      {todo.length ? (
        <Surface padding="none">
          {todo.map((m) => (
            <MoveRow key={m.id} move={m} now={now} onToggle={canCheck ? () => onToggle(m) : undefined} />
          ))}
        </Surface>
      ) : null}
      {done.length ? (
        <section className="flex flex-col gap-2" aria-label="Checked off" data-testid="moves-done">
          <SectionTitle>Checked off</SectionTitle>
          <Surface padding="none">
            {done.map((m) => (
              <MoveRow key={m.id} move={m} now={now} onToggle={canCheck ? () => onToggle(m) : undefined} />
            ))}
          </Surface>
        </section>
      ) : null}
      {notes.missingLeagues.length ? <Note>{`${notes.missingLeagues.join(", ")} could not be read, so its moves are not here yet.`}</Note> : null}
      {notes.proLocked ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="moves-pro-note">
          <Note>Waiver and trade moves are part of Pro.</Note>
          <ButtonLink href="/premium" variant="secondary" size="sm">See Pro</ButtonLink>
        </div>
      ) : null}
      {list.length ? <Note>Checking a move off only marks it here. It never changes your league.</Note> : null}
    </main>
  );
}

function Note({ children, role }: { children: string; role?: "alert" }) {
  return (
    <p className="m-0 text-sm" role={role} style={{ color: "var(--color-text-secondary)" }}>
      {children}
    </p>
  );
}

function MoveRow({ move, now, onToggle }: { move: DeskMove; now: number; onToggle?: () => void }) {
  const by = move.deadline?.at ? kickoffText(move.deadline.at, now) : null;
  const who = movePlayer(move, null, null);
  const sub = [`${moveKindWord(move.kind)} in ${move.league_name}`, by ? `by ${by}` : ""].filter(Boolean).join(", ");
  const subtitle = [sub, move.reason].filter(Boolean).join(". ");
  const done = Boolean(move.done);
  return (
    <div className={`flex items-stretch border-b last:border-b-0${onToggle ? " move-row" : ""}`} data-testid="move-row" data-done={done ? "true" : undefined} style={{ borderColor: "var(--color-border)" }}>
      {onToggle ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          aria-label={`${move.headline}, ${move.league_name}`}
          onClick={onToggle}
          className="flex shrink-0 items-center justify-center"
          style={{ width: 52, minHeight: "var(--touch-target-min)", background: "transparent", border: 0, cursor: "pointer" }}
          data-testid={`move-check-${move.id}`}
        >
          <span
            aria-hidden="true"
            className="inline-flex items-center justify-center"
            style={{
              width: 26,
              height: 26,
              borderRadius: "50%",
              color: "var(--color-on-accent)",
              background: done ? "var(--color-success)" : "transparent",
              border: `var(--border-width-default) solid ${done ? "var(--color-success)" : "var(--color-border-strong)"}`,
            }}
          >
            {done ? <Icon name="check" size="sm" /> : null}
          </span>
        </button>
      ) : null}
      <div className="min-w-0 flex-1" style={{ opacity: done ? 0.7 : 1 }}>
        <ListRow
          testId={`move-open-${move.id}`}
          href={moveHref(move)}
          divider={false}
          avatar={
            who ? (
              <PlayerAvatarSlot player={{ id: who.id, name: who.name, position: who.position, team: who.team }} tier="row" nonInteractive="inside the row's own link, which opens the league page for this move" />
            ) : (
              <PlaceCrest crest={{ kind: "league", seed: move.league_id }} name={move.league_name} />
            )
          }
          title={move.headline}
          subtitle={subtitle || undefined}
          ariaLabel={`${move.action ?? "Open"}: ${move.headline}. ${move.league_name}. ${move.reason ?? ""}`.trim()}
        />
      </div>
    </div>
  );
}
