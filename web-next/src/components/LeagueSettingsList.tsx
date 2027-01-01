"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { ErrorState } from "@/components/ErrorState";
import { PickerSheet } from "@/components/PickerSheet";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SkeletonText } from "@/components/Skeleton";
import { useAuth } from "@/context/AuthContext";
import { api, ApiError } from "@/lib/api";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { loadData } from "@/lib/loadState";
import {
  SETTINGS_COPY,
  pickerTitle,
  resetChoice,
  segmentOptions,
  settingRowView,
  type SettingRow,
  type SettingsCheck,
} from "@/lib/leagueSettingsCheck";
import { useAfterLeagueSettingsSaved } from "@/lib/useLeagueSettingsRefresh";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";

const RESET_KEY = "__reset__";

/** A league the plan does not cover answers 402 or 403 on this read: say so plainly instead of a broken page. */
function isLocked(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 402 || error.status === 403);
}

/**
 * The "League settings" rows for one league: value, where it came from, and Change (the shared picker sheet; plus "Use what we
 * read" / "Use our guess" when the answer is the person's own). An older server has no check: nothing renders.
 */
export function useLeagueSettingsCheck(leagueId: string) {
  const [locked, setLocked] = useState(false);
  const load = useRefreshableLoad<SettingsCheck | null>(
    async () => {
      try {
        return await api.getLeagueSettingsCheck(leagueId);
      } catch (error) {
        setLocked(isLocked(error));
        throw error;
      }
    },
    leagueId,
    0,
    (error) => (isLocked(error) ? SETTINGS_COPY.lockedLeague : toUserErrorMessage(error, SETTINGS_COPY.loadFailed)),
  );
  return { load, locked };
}

/** True when the server has nothing to show (an older server): the page hides the whole settings place for it. */
export function settingsCheckAbsent(read: ReturnType<typeof useLeagueSettingsCheck>): boolean {
  const data = loadData(read.load.state);
  return read.load.state.status === "ready" && (!data || data.rows.length === 0);
}

export function LeagueSettingsList({ leagueId, read }: { leagueId: string; read: ReturnType<typeof useLeagueSettingsCheck> }) {
  const { session } = useAuth();
  const afterSaved = useAfterLeagueSettingsSaved(leagueId);
  const [fresh, setFresh] = useState<{ leagueId: string; check: SettingsCheck } | null>(null);
  const [editing, setEditing] = useState<SettingRow | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ key: string; value: string | null } | null>(null);
  const { load, locked } = read;

  if (!session) {
    return (
      <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
        {SETTINGS_COPY.signedOut}
      </p>
    );
  }
  if (load.state.status === "loading") return <SkeletonText lines={4} label="League settings" />;
  if (load.state.status === "error") {
    return locked ? (
      <p className="m-0 text-body-sm" role="status" style={{ color: "var(--color-text-secondary)" }}>
        {load.state.message}
      </p>
    ) : (
      <ErrorState compact message={load.state.message} onRetry={load.retry} />
    );
  }
  const check = fresh?.leagueId === leagueId ? fresh.check : loadData(load.state);
  if (!check || check.rows.length === 0) return null;

  const save = async (key: string, value: string | null) => {
    const row = check.rows.find((candidate) => candidate.key === key);
    if (!row || saving) return;
    const option = value === null ? null : row.options?.find((candidate) => String(candidate.value) === value);
    setSaving(key);
    setFailed(null);
    try {
      const next = await api.saveLeagueSettingsCheck(leagueId, { answers: { [key]: option ? option.value : null } });
      if (!next) throw new Error("no_answer");
      setFresh({ leagueId, check: next });
      afterSaved();
    } catch {
      setFailed({ key, value });
    } finally {
      setSaving(null);
    }
  };

  const reset = editing ? resetChoice(editing, check) : null;
  const pickerOptions = editing
    ? [...segmentOptions(editing).map((option) => ({ value: option.key, label: option.label })), ...(reset ? [{ value: RESET_KEY, label: reset.label }] : [])]
    : [];

  return (
    <div className="flex flex-col gap-2" data-testid="league-settings-list">
      {load.state.status === "ready" && load.state.refreshFailed ? <RefreshFailedStrip onRetry={load.retry} /> : null}
      <ul className="m-0 flex list-none flex-col p-0">
        {check.rows.map((row, i) => {
          const view = settingRowView(row);
          return (
            <li
              key={row.key}
              className="flex items-center justify-between gap-3 py-2"
              style={{ minHeight: "var(--touch-target-min)", borderTop: i > 0 ? "var(--border-width-default) solid var(--color-border)" : undefined }}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-body font-bold">{view.title}</span>
                <span className="block text-caption" style={{ color: "var(--color-text-muted)" }}>
                  {view.source}
                </span>
              </span>
              <span className="text-body-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
                {saving === row.key ? "Saving…" : view.value}
              </span>
              {view.canChange ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={saving !== null}
                  onClick={() => setEditing(row)}
                  aria-label={`${SETTINGS_COPY.change} ${view.title}. Now ${view.value}`}
                >
                  {SETTINGS_COPY.change}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {failed ? <RefreshFailedStrip text={SETTINGS_COPY.saveFailed} onRetry={() => void save(failed.key, failed.value)} testId="league-settings-save-failed" /> : null}
      <p className="m-0 text-caption" style={{ color: "var(--color-text-muted)" }}>
        {SETTINGS_COPY.footnote}
      </p>
      {editing ? (
        <PickerSheet
          open
          onClose={() => setEditing(null)}
          title={pickerTitle(editing)}
          description={editing.help ?? undefined}
          options={pickerOptions}
          value={editing.source === "you" && editing.value !== null ? String(editing.value) : null}
          onPick={(value) => void save(editing.key, value === RESET_KEY ? null : value)}
        />
      ) : null}
    </div>
  );
}
