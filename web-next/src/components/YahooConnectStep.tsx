"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/Button";
import { SkeletonRows } from "@/components/Skeleton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useAuth } from "@/context/AuthContext";
import { trackImportFailed, trackImportStarted } from "@/lib/importAnalytics";
import { api, type YahooLeagueOption } from "@/lib/api";
import {
  YAHOO_CONNECT_LABEL,
  YAHOO_NO_LEAGUES,
  YAHOO_PICK_HEADING,
  YAHOO_CHECK_FAILED,
  YAHOO_UNAVAILABLE,
  YAHOO_WHY,
  parseYahooReturn,
  yahooNeedsConnect,
  yahooReasonMessage,
} from "@/lib/yahooConnect";
import { toUserErrorMessage } from "@/lib/errorMessages";

type Phase = "checking" | "unavailable" | "statusFailed" | "connect" | "loading" | "pick";

/**
 * Yahoo half of the Connect League flow (EspnImportForm platform="yahoo"). Yahoo has no league-ID lookup: the user signs
 * in with Yahoo (OAuth, full-page redirect through the API callback), comes back to /connect-league?yahoo=connected, and
 * picks a league from their own list. `onPick` hands the chosen league key to the shared preview -> team -> save flow.
 */
export function YahooConnectStep({ onPick, disabled }: { onPick: (league: YahooLeagueOption) => Promise<string | null>; disabled?: boolean }) {
  const { session, signInAsGuest } = useAuth();
  const [loadedPhase, setPhase] = useState<Phase>("checking");
  // A failed Yahoo round trip (?yahoo=error&yahoo_reason=...) is shown once, on arrival.
  const [message, setMessage] = useState<string | null>(() => {
    const returned = typeof window === "undefined" ? null : parseYahooReturn(window.location.search);
    return returned && !returned.connected ? yahooReasonMessage(returned.reason) : null;
  });
  const [leagues, setLeagues] = useState<YahooLeagueOption[]>([]);
  const [busy, setBusy] = useState(false);
  // The list could not be read (offline, server error): the pick phase offers Retry, never just a dead end with Disconnect.
  const [listFailed, setListFailed] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [statusAttempt, setStatusAttempt] = useState(0);
  // The Yahoo round trip ended in an error (denied, expired state, token exchange refused): record the cause once.
  useEffect(() => {
    const returned = typeof window === "undefined" ? null : parseYahooReturn(window.location.search);
    if (returned && !returned.connected) trackImportFailed("yahoo", returned.reason || "exchange_failed");
  }, []);
  // No session yet (landing, signed out): nothing to look up, go straight to Connect (which starts a guest session).
  const phase: Phase = session ? loadedPhase : "connect";

  const loadLeagues = useCallback(async () => {
    setPhase("loading");
    setListFailed(false);
    setMessage(null); // a new read replaces what the last one said
    try {
      const result = await api.listYahooLeagues();
      if (!result.ok) {
        setMessage(yahooReasonMessage(result.reason, result.message));
        setListFailed(!yahooNeedsConnect(result.reason));
        setPhase(yahooNeedsConnect(result.reason) ? "connect" : "pick");
        setLeagues([]);
        return;
      }
      setLeagues(result.leagues ?? []);
      setPhase("pick");
    } catch (error) {
      setMessage(toUserErrorMessage(error, yahooReasonMessage("yahoo_unavailable")));
      setListFailed(true);
      setPhase("pick");
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    let live = true;
    api
      .getYahooStatus()
      .then((status) => {
        if (!live) return;
        if (!status.ok || !status.available) {
          setPhase("unavailable");
        } else if (status.connected) {
          void loadLeagues();
        } else {
          setPhase("connect");
        }
      })
      // The status request itself failed (offline): that is "could not check", with a Retry, not "Yahoo is unavailable".
      .catch(() => live && setPhase("statusFailed"));
    return () => {
      live = false;
    };
  }, [session, loadLeagues, statusAttempt]);

  const connect = async () => {
    setBusy(true);
    setMessage(null);
    trackImportStarted("yahoo");
    try {
      if (!session) {
        const { error } = await signInAsGuest();
        if (error) {
          setMessage(error);
          setBusy(false);
          trackImportFailed("yahoo", "guest_session_failed");
          return;
        }
      }
      const result = await api.startYahooOAuth("web");
      if (!result.ok || !result.authorize_url) {
        setMessage(yahooReasonMessage(result.reason, result.message));
        setBusy(false);
        trackImportFailed("yahoo", result.reason || "oauth_start_failed");
        return;
      }
      window.location.assign(result.authorize_url);
    } catch (error) {
      setMessage(toUserErrorMessage(error, yahooReasonMessage("yahoo_unavailable")));
      setBusy(false);
      trackImportFailed("yahoo", "exception", error);
    }
  };

  /** Yahoo can refuse the sign-in after the list loaded: back to Connect with its message, since the list has no Connect button. */
  const pick = async (league: YahooLeagueOption) => {
    const reason = await onPick(league);
    if (!reason) return;
    setLeagues([]);
    setMessage(yahooReasonMessage(reason));
    setPhase("connect");
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      const result = await api.disconnectYahoo();
      if (result.ok) {
        setLeagues([]);
        setPhase("connect");
        setMessage(null);
      } else {
        setMessage(yahooReasonMessage(result.reason, result.message));
      }
    } catch (error) {
      setMessage(toUserErrorMessage(error, yahooReasonMessage("yahoo_unavailable")));
    } finally {
      setBusy(false);
    }
  };

  if (phase === "checking" || phase === "loading") {
    return (
      <div role="status" aria-label="Checking your Yahoo account" data-testid="yahoo-skeleton">
        <SkeletonRows count={2} />
      </div>
    );
  }

  if (phase === "unavailable") {
    return (
      <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
        {YAHOO_UNAVAILABLE}
      </p>
    );
  }

  if (phase === "statusFailed") {
    return (
      <div className="flex flex-col gap-2" data-testid="yahoo-status-failed">
        <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>{YAHOO_CHECK_FAILED}</p>
        <Button type="button" variant="secondary" onClick={() => { setPhase("checking"); setStatusAttempt((n) => n + 1); }}>Try again</Button>
      </div>
    );
  }

  if (phase === "connect") {
    return (
      <div className="flex flex-col gap-3" data-testid="yahoo-connect">
        <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }}>
          {YAHOO_WHY}
        </p>
        {message ? (
          <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
            {message}
          </p>
        ) : null}
        <Button type="button" onClick={() => void connect()} loading={busy} disabled={disabled}>
          {YAHOO_CONNECT_LABEL}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="yahoo-leagues">
      <span className="text-xs font-bold  tracking-wide" style={{ color: "var(--color-text-muted)" }}>
        {YAHOO_PICK_HEADING}
      </span>
      {message ? (
        <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
          {message}
        </p>
      ) : null}
      {leagues.length === 0 && !message ? (
        <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }}>
          {YAHOO_NO_LEAGUES}
        </p>
      ) : null}
      {listFailed ? <Button type="button" variant="secondary" onClick={() => void loadLeagues()} data-testid="yahoo-retry">Try again</Button> : null}
      <div className="flex flex-col gap-2">
        {leagues.map((league) => (
          <button
            key={league.league_key}
            type="button"
            disabled={disabled}
            onClick={() => void pick(league)}
            className="glass-surface text-left px-4 py-3"
            style={{ color: "var(--color-text-primary)" }}
          >
            <span className="block font-bold">{league.name}</span>
            <span className="block text-xs" style={{ color: "var(--color-text-muted)" }}>
              {league.season} season · {league.team_count} teams
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setConfirmDisconnect(true)}
        disabled={busy}
        className="text-xs font-bold self-start inline-flex items-center min-h-[var(--touch-target-min)]"
        style={{ color: "var(--color-text-muted)" }}
      >
        Disconnect Yahoo
      </button>
      <ConfirmDialog
        open={confirmDisconnect}
        title="Disconnect Yahoo?"
        message="Your saved Yahoo leagues stay in FantasyDesk but stop loading until you connect again."
        confirmLabel="Disconnect"
        destructive
        onConfirm={() => { setConfirmDisconnect(false); void disconnect(); }}
        onCancel={() => setConfirmDisconnect(false)}
      />
    </div>
  );
}
