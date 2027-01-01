"use client";

import { useState } from "react";

import { useLeagueCommand } from "@/components/SimLeagueHooks";
import { InfoCard, SetupNote, SetupToggleGroup, SetupToggleRow } from "@/components/SimSetupParts";
import { Button } from "@/components/Button";
import { MY_SETTINGS_CLOSED, MY_SETTINGS_FAILED, MY_SETTINGS_TITLE, MY_SETTINGS_WHEN, UNTOUCHABLE_HELP, UNTOUCHABLE_OFF, UNTOUCHABLE_ON, mySettingsRows, mySettingsSummary, untouchableLine, type SimMyChoice, type SimMySettings } from "@/lib/simMySettings";

/**
 * "My team settings" on the team page of a friends league: what the AI may do for this person while they are away. Three switches, one live
 * summary. A flip shows at once and rolls back, with a plain message in the page notice, when the league does not take it. Mobile twin: mobile/src/components/SimMyTeamSettings.tsx.
 */
export function SimMyTeamSettings({ id, week, settings, closed, aiTrades, onChanged, onFail }: { id: string; week: number; settings: SimMySettings; closed: boolean; aiTrades: boolean; onChanged: () => Promise<void>; onFail: (message: string) => void }) {
  const cmd = useLeagueCommand(id);
  const [pending, setPending] = useState<Partial<Record<SimMyChoice, boolean>>>({});
  const rows = mySettingsRows(settings, pending, closed, aiTrades);

  const flip = async (key: SimMyChoice, next: boolean) => {
    setPending((p) => ({ ...p, [key]: next }));
    const out = await cmd.run({ kind: "my_settings", [key]: next }, week);
    if (out?.kind === "done") await onChanged();
    else onFail(out && "message" in out && out.message ? out.message : MY_SETTINGS_FAILED);
    setPending((p) => {
      const rest = { ...p };
      delete rest[key];
      return rest;
    });
  };

  return (
    <div id="my-team-settings" data-testid="my-team-settings">
      <InfoCard glyph="robot" title={MY_SETTINGS_TITLE} summary={mySettingsSummary(settings, pending, aiTrades)} summaryTestId="my-team-settings-summary">
        <SetupToggleGroup>
          {rows.map((row, i) => (
            <SetupToggleRow
              key={row.key}
              first={i === 0}
              glyph={row.glyph}
              label={row.label}
              note={row.note}
              checked={row.checked}
              disabled={row.disabled || cmd.busy}
              reason={row.reason}
              onChange={(next) => void flip(row.key, next)}
            />
          ))}
        </SetupToggleGroup>
        <SetupNote>{closed ? MY_SETTINGS_CLOSED : MY_SETTINGS_WHEN}</SetupNote>
        {untouchableLine(settings) ? <p className="text-sm font-bold" data-testid="untouchable-line">{untouchableLine(settings)}</p> : null}
      </InfoCard>
    </div>
  );
}

/** The player sheet's "Mark Untouchable" button, next to the trade-block one: only for one of your own players in a friends league. */
export function SimUntouchableToggle({ id, week, player, on, onChanged, onFail }: { id: string; week: number; player: { id: string; name: string }; on: boolean; onChanged: (on: boolean) => Promise<void>; onFail: (message: string) => void }) {
  const cmd = useLeagueCommand(id);
  const [shown, setShown] = useState<boolean | null>(null);
  const value = shown ?? on;
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={cmd.busy}
      aria-pressed={value}
      aria-label={`${value ? UNTOUCHABLE_OFF : UNTOUCHABLE_ON}: ${player.name}`}
      title={UNTOUCHABLE_HELP}
      onClick={async () => {
        const next = !value;
        setShown(next);
        const out = await cmd.run({ kind: "untouchable", player: player.id, on: next }, week);
        if (out?.kind === "done") await onChanged(next);
        else {
          setShown(null);
          onFail(out && "message" in out && out.message ? out.message : MY_SETTINGS_FAILED);
        }
      }}
    >
      {value ? UNTOUCHABLE_OFF : UNTOUCHABLE_ON}
    </Button>
  );
}
