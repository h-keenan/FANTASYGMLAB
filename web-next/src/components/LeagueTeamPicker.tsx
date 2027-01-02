"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/Button";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { TeamAvatar } from "@/components/TeamAvatar";
import { StructuredRow, StructuredRowList } from "@/components/ui/StructuredRow";
import { api } from "@/lib/api";
import { simFmtRecord, simGameReasonMessage, type SimImportTeam } from "@/lib/simGame";
import { SIM_TEAM_PICK } from "@/lib/simPresentation";

type State = { status: "loading" } | { status: "ready"; teams: SimImportTeam[] } | { status: "error"; message: string };

/**
 * "Which team is yours?" for a league where the account could not be matched to a roster.
 * One tap picks; the caller saves it and asks again with that roster id.
 */
export function LeagueTeamPicker({ leagueId, onPick }: { leagueId: string; onPick: (rosterId: string) => void }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.getSimLeagueTeams(leagueId).then(
      (res) => {
        if (cancelled) return;
        if (res.reason || !res.teams?.length) {
          setState({ status: "error", message: simGameReasonMessage(res.reason || "league_unavailable", res) });
        } else {
          setState({ status: "ready", teams: res.teams });
        }
      },
      () => {
        if (!cancelled) setState({ status: "error", message: SIM_TEAM_PICK.loadError });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [leagueId, attempt]);

  if (state.status === "loading") return <SkeletonCard lines={4} />;
  if (state.status === "error") {
    return (
      <>
        <p role="alert" className="text-sm" style={{ color: "var(--color-warning)" }}>
          {state.message}
        </p>
        <Button
          variant="secondary"
          onClick={() => {
            setState({ status: "loading" });
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </>
    );
  }
  return (
    <section className="flex flex-col gap-3" aria-labelledby="sim-team-pick">
      <SectionHeading id="sim-team-pick" note={SIM_TEAM_PICK.body}>
        {SIM_TEAM_PICK.title}
      </SectionHeading>
      <StructuredRowList
        items={state.teams}
        top={state.teams.length}
        ariaLabel="Teams in this league"
        renderRow={(team) => (
          <StructuredRow
            key={team.roster_id}
            /* team-tap-exempt: a picker row selects the team, it is itself the tap target */
            lead={<TeamAvatar avatarUrl={team.avatar_url} name={team.team_name} seat={team.roster_id} size={36} />}
            title={team.owner_name && team.owner_name !== team.team_name ? `${team.team_name} (${team.owner_name})` : team.team_name}
            wrapTitle
            pills={[{ key: "record", label: simFmtRecord(team) }]}
            highlight={team.is_you}
            onOpen={() => onPick(team.roster_id)}
            testId={`sim-team-${team.roster_id}`}
          />
        )}
      />
    </section>
  );
}
