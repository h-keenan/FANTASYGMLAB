"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SettingsQuestions } from "@/components/SettingsQuestions";
import { Surface } from "@/components/ui/Surface";
import { api } from "@/lib/api";
import {
  SETTINGS_COPY,
  allAnswered,
  answersBody,
  initialPicks,
  questionRows,
  todayCardSentence,
  type SettingsCheck,
} from "@/lib/leagueSettingsCheck";

/**
 * The one-time "Check your league settings" card on a league's Today page, above the best move. Save sends the answers, "Not now"
 * sends `later`; either way the card is gone for good (the server stops asking). A failed save keeps the answers and offers Try again.
 */
export function LeagueSettingsCard({
  leagueId,
  check,
  onSaved,
  onDone,
}: {
  leagueId: string;
  check: SettingsCheck;
  /** Answers were saved: the page reads everything that depends on the league again. */
  onSaved: () => void;
  /** The card is finished (saved or not now). */
  onDone: () => void;
}) {
  const rows = questionRows(check);
  const [picks, setPicks] = useState(() => initialPicks(rows));
  const [busy, setBusy] = useState<"save" | "later" | null>(null);
  const [failed, setFailed] = useState<"save" | "later" | null>(null);

  const send = async (mode: "save" | "later") => {
    if (busy) return;
    setBusy(mode);
    setFailed(null);
    try {
      const fresh = await api.saveLeagueSettingsCheck(leagueId, mode === "save" ? { answers: answersBody(rows, picks) } : { answers: {}, later: true });
      if (!fresh) throw new Error("no_answer");
      if (mode === "save") onSaved();
      onDone();
    } catch {
      setFailed(mode);
      setBusy(null);
    }
  };

  return (
    <Surface variant="primary" padding="lg" className="flex flex-col gap-3" testId="league-settings-card">
      <h2 className="m-0" style={{ font: "var(--font-card-title)" }}>
        {SETTINGS_COPY.todayTitle}
      </h2>
      <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
        {todayCardSentence(check)}
      </p>
      <SettingsQuestions compact rows={rows} picks={picks} onChange={setPicks} disabled={busy !== null} />
      {failed ? <RefreshFailedStrip text={SETTINGS_COPY.saveFailed} onRetry={() => void send(failed)} testId="league-settings-card-failed" /> : null}
      <Button type="button" fullWidth onClick={() => void send("save")} disabled={!allAnswered(rows, picks) || busy === "later"} loading={busy === "save"}>
        {busy === "save" ? "Saving…" : SETTINGS_COPY.save}
      </Button>
      <Button type="button" variant="ghost" fullWidth onClick={() => void send("later")} disabled={busy === "save"} loading={busy === "later"}>
        {SETTINGS_COPY.notNow}
      </Button>
    </Surface>
  );
}
