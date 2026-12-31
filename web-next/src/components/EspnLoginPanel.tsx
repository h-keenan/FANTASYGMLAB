"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { InfoToggle } from "@/components/InfoToggle";
import { Input } from "@/components/Input";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { api } from "@/lib/api";
import { ESPN_COOKIE_STEPS, ESPN_LOGIN_ASK, ESPN_LOGIN_REFUSED, ESPN_LOGIN_REFUSED_ASK, ESPN_LOGIN_WHY, espnCredentialFailureMessage } from "@/lib/leaguePlatform";
import { toUserErrorMessage } from "@/lib/errorMessages";

/**
 * Connect an ESPN login (espn_s2 + SWID) so private ESPN leagues can be read.
 * The values go to POST /v1/espn/credentials and are never shown back. With a
 * league id + season the server proves the login on that league first, so a
 * typo is caught here ("test on your league") rather than as an empty league.
 */
export function EspnLoginPanel({
  leagueId,
  season,
  refused = false,
  onConnected,
}: {
  leagueId?: string;
  season?: number;
  /** A login is saved but ESPN stopped accepting it: ask for fresh values instead of a first connect. */
  refused?: boolean;
  onConnected: () => void;
}) {
  const [espnS2, setEspnS2] = useState("");
  const [swid, setSwid] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!espnS2.trim() || !swid.trim()) {
      setMessage("Paste both espn_s2 and SWID.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.saveEspnCredentials({ espnS2, swid, leagueId, season });
      if (!result?.ok) {
        setMessage(espnCredentialFailureMessage(result));
        return;
      }
      // Drop the cookie values from state as soon as they're saved.
      setEspnS2("");
      setSwid("");
      onConnected();
    } catch (error) {
      setMessage(toUserErrorMessage(error, "Something went wrong."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-label="Connect your ESPN login">
      <div className="flex items-center justify-between gap-2">
        <p className="m-0 text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
          {refused ? ESPN_LOGIN_REFUSED_ASK : ESPN_LOGIN_ASK}
        </p>
        <InfoToggle open={helpOpen} onToggle={() => setHelpOpen((v) => !v)} label="How the ESPN login works" />
      </div>
      {helpOpen ? (
        <div
          className="glass-input flex flex-col gap-2 px-3 py-3 text-xs motion-in"
          data-motion="in"
          style={{ borderLeft: "var(--border-width-semantic) solid var(--color-accent)", color: "var(--color-text-secondary)" }}
        >
          <p className="m-0">{ESPN_LOGIN_WHY}</p>
          <p className="m-0 font-bold" style={{ color: "var(--color-text-primary)" }}>
            How to find espn_s2 and SWID
          </p>
          <ol className="m-0 pl-4 flex flex-col gap-1">
            {ESPN_COOKIE_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      ) : null}
      <label className="flex flex-col gap-1 text-sm">
        espn_s2
        <Input type="password" value={espnS2} onChange={(e) => setEspnS2(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        SWID
        <Input
          value={swid}
          onChange={(e) => setSwid(e.target.value)}
          placeholder="{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {message ? (
        <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
          {message}
        </p>
      ) : null}
      <Button type="submit" loading={busy}>
        {busy ? "Testing on your league…" : leagueId ? "Test on my league and connect" : "Save ESPN login"}
      </Button>
    </form>
  );
}

/** One line: "ESPN login connected" + Remove. Renders nothing until a login is saved. */
export function EspnLoginStatus({ saved, refused = false, onRemoved }: { saved: boolean; refused?: boolean; onRemoved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (!saved) return null;
  const remove = async (): Promise<boolean> => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.deleteEspnCredentials();
      if (result?.ok) {
        onRemoved();
        return true;
      }
      setMessage(espnCredentialFailureMessage(result));
      return false;
    } catch (error) {
      setMessage(toUserErrorMessage(error, "Something went wrong."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: "var(--color-text-secondary)" }}>
      <span>{refused ? ESPN_LOGIN_REFUSED : "ESPN login connected (private leagues can load)."}</span>
      <ConfirmInPlace
        plain
        variant="row"
        mode="ask"
        label="Remove"
        prompt="Remove your ESPN login? Your private ESPN leagues stop loading until you connect again."
        confirmLabel="Remove"
        errorText="Could not remove it. Try again."
        disabled={busy}
        triggerClassName="font-bold"
        triggerStyle={{ color: "var(--color-accent)", background: "none", border: 0, minHeight: "var(--touch-target-min)", padding: "0 var(--space-sm)", cursor: "pointer" }}
        onConfirm={remove}
      />
      {message ? (
        <span role="alert" style={{ color: "var(--color-warning)" }}>
          {message}
        </span>
      ) : null}
    </div>
  );
}
