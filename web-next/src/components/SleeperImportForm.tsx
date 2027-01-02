"use client";

import { HelpLink } from "@/components/HelpLink";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { api, type SaveLeagueResponse, type SleeperLeagueSummary } from "@/lib/api";
import { LEAGUE_CAP_UPSELL, isSaveFailure, saveFailureMessage } from "@/lib/leagueSave";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { LeagueReplacePanel } from "@/components/LeagueReplacePanel";
import { useLeagueSlots } from "@/lib/useLeagueSlots";
import { needsReplace, pickHint, pickLimit, replaceFailedMessage, togglePick } from "@/lib/leagueSlots";
import { useAuth } from "@/context/AuthContext";
import { trackFeatureUse } from "@/lib/analytics";
import { importProviderOf, trackImportCompleted, trackImportFailed, trackImportStarted } from "@/lib/importAnalytics";
import { trackConnectCta, trackConnectPlatform, trackLeaguesFound } from "@/lib/connectAnalytics";
import { HeroCard, HeroLinks, HeroUsernameForm } from "@/components/LandingHeroCard";
import { CONNECT_CHECKING_SLOW_MS, connectCheckingLines } from "@/lib/connectChecking";
import { readLandingDraft } from "@/lib/landingHeroField";
import { redeemWaitingReferral } from "@/lib/referralRedeemWeb";
import { SampleLeagueButton } from "@/components/SampleLeagueBanner";
import { describeSleeperConnectError, isConnectivityFailure, type SleeperConnectError } from "@/lib/sleeperConnectErrors";
import { EspnImportForm, PlatformHelp } from "@/components/EspnImportForm";
import { InfoToggle } from "@/components/InfoToggle";
import { PlatformBadge } from "@/components/PlatformBadge";
import { parseYahooReturn } from "@/lib/yahooConnect";
import { LeagueWarmupProgress } from "@/components/LeagueWarmupProgress";
import { Button } from "@/components/Button";
import { Input } from "@/components/Input";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { SkeletonRows } from "@/components/Skeleton";
import { LeagueCrest } from "@/components/LeagueCrest";
import {
  CONNECT_ACCOUNT_LABEL,
  CONNECT_FIELD_LABEL,
  CONNECT_PLATFORMS,
  CONNECT_PLACEHOLDER,
  CONNECT_PRIMARY_LABEL,
  CONNECT_STEP_BACK_LABEL,
  CONNECT_TRUST_LINE,
  CONNECT_FIND_USERNAME,
  CONNECT_WHAT_IS_SLEEPER,
  connectCtaLabel,
  connectPlatformLabel,
  type ConnectPlatformKey,
  defaultLeagueSelection,
  groupLeaguesBySeason,
  leagueMeta,
  mergeOutcomes,
  partialSaveLine,
  planSaves,
  retryableFailures,
  summarizeSaves,
  type SaveOutcome,
} from "@/lib/connectFlow";
import { Icon } from "@/components/ui/Icon";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useFieldError } from "@/lib/fieldError";
import { useRadioGroup } from "@/lib/useRadioGroup";

/**
 * Ports app.py's guest Sleeper-username import (load_leagues_for_username /
 * the launch form, app.py:13617-13712, 6268-6350): a single username input,
 * "Load my leagues" CTA, auto-continue on exactly one eligible league, a
 * picker when there's more than one. Requires a Supabase session first
 * (anonymous "guest" or signed-in) — see AuthContext's signInAsGuest and
 * the PR description for why this mirrors mobile's reference
 * implementation rather than Streamlit's sessionless guest model.
 *
 * Audit finding, 2026-10-20: this is web-next's only "connect a Sleeper
 * league" flow (reached both from "/" onboarding and from /connect-league),
 * and it had zero analytics wiring -- the entire League Import funnel step
 * (modules.launch_analytics.FUNNEL_STEPS' "League Import": "league_import_
 * completed") and the sleeper_connected relaunch-taxonomy event had never
 * fired once from web-next. The four events wired below
 * (sleeper_connected, league_import_started, league_import_completed,
 * league_import_failed) are all pre-existing TRACKED_EVENTS entries;
 * placement/once_key choices mirror app.py's own emission sites for the
 * same user actions (load_leagues_for_username / set_selected_league)
 * exactly, so Founder Analytics' funnel keeps the same semantics it
 * already has for the legacy surface.
 */
/**
 * The Connect League flow (redesign 2026-11): one screen of five equal platform tiles (Sleeper, Yahoo, ESPN, Fleaflicker,
 * MFL). Tapping a tile shows only that platform's step (a username field, the Yahoo sign-in, or the ID stepper); Back returns
 * to the tiles. The sample league is a secondary button under the tiles and the account sign-in a small text row, so every
 * previous capability is still one tap away. Copy and rules live in lib/connectFlow.ts. Mobile twin: the Add league sheet
 * in screens/HomeScreen.tsx.
 */
/** One season's leagues: a radio group when only one league may be picked (shared arrow keys), checkboxes when several may. */
function SeasonLeagueGroup({ group, limit, selected, onToggle }: { group: { season: string; leagues: SleeperLeagueSummary[] }; limit: number | null; selected: string[]; onToggle: (leagueId: string) => void }) {
  const radios = useRadioGroup(group.leagues.findIndex((league) => selected.includes(league.league_id)));
  return (
    <div className="flex flex-col gap-2" {...(limit === 1 ? radios.group : {})} aria-label={limit === 1 ? `${group.season} season` : undefined}>
      <span className="text-xs font-bold  tracking-wide" style={{ color: "var(--color-text-muted)" }}>
        {group.season} season
      </span>
      {group.leagues.map((league, leagueIndex) => {
        const on = selected.includes(league.league_id);
        return (
          <button
            key={league.league_id}
            type="button"
            {...(limit === 1 ? radios.item(leagueIndex) : { role: "checkbox" as const, "aria-checked": on })}
            aria-label={`${league.name}, ${leagueMeta(league)}`}
            onClick={() => onToggle(league.league_id)}
            className="glass-surface flex items-center gap-3 px-3 py-2 text-left"
            style={{
              minHeight: "var(--touch-target-min)",
              color: "var(--color-text-primary)",
              borderLeft: on ? "var(--border-width-semantic) solid var(--color-accent)" : undefined,
            }}
          >
            <LeagueCrest leagueId={league.league_id} name={league.name} avatarUrl={league.avatar_url} size={36} />
            <span className="min-w-0 flex-1">
              <span className="block font-bold">{league.name}</span>
              <span className="block text-xs" style={{ color: "var(--color-text-muted)" }}>
                {leagueMeta(league)}
              </span>
            </span>
            <span
              aria-hidden="true"
              className="flex shrink-0 items-center justify-center font-bold"
              style={{
                width: 22,
                height: 22,
                borderRadius: "var(--radius-control)",
                border: "1px solid var(--color-border)",
                background: on ? "var(--color-accent)" : "transparent",
                color: "var(--color-on-accent)",
              }}
            >
              {on ? <Icon name="check" size="sm" /> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function SleeperImportForm({
  onLeagueChosen,
  sampleCtaBelow = false,
  onStartSession,
  accountSlot,
  initialPlatform = null,
  variant = "tiles",
  onSignInClick,
  submitLabel,
}: {
  onLeagueChosen: (leagueId: string, leagueName: string) => void;
  /** The caller already renders its own "Try a sample league" button under this
   * form; skip the one the error state would add so the user never sees two. */
  sampleCtaBelow?: boolean;
  /** Fires right before a disposable guest session is created by Connect (the landing keeps the form mounted). */
  onStartSession?: () => void;
  /** Rendered under the account row (sign in / create an account). Omitted: no account row. */
  accountSlot?: ReactNode;
  /** Open straight on this platform's step (a saved Yahoo / ESPN league whose login ended sends people here). */
  initialPlatform?: ConnectPlatformKey | null;
  /**
   * "tiles" (default): five platform tiles, each opening its step (Add a league, the tour's connect card).
   * "hero" (the front page, 2027-01-01): the Sleeper username field is the card itself; the other platforms are links under it
   * that open their own step in the same place, with Back returning to the field. The same Sleeper step, handlers and errors.
   */
  variant?: "tiles" | "hero" | "onboarding";
  /** Onboarding only: the Sleeper step's main button names the platform ("Connect Sleeper"). */
  submitLabel?: string;
  /** Hero only: the "Sign in or create an account" link (the front page opens its Log in pop-up). */
  onSignInClick?: () => void;
}) {
  const hero = variant === "hero";
  const onboarding = variant === "onboarding";
  // Back from Yahoo's sign-in (the API callback redirects to /connect-league?yahoo=connected|error): reopen the Yahoo step.
  // This form is only rendered client-side behind the session gate, so reading the URL here cannot mismatch hydration.
  const [platform, setPlatform] = useState<ConnectPlatformKey | null>(() =>
    typeof window !== "undefined" && parseYahooReturn(window.location.search) ? "yahoo" : initialPlatform,
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  // A platform's step stays mounted (hidden) once opened, and so do the tiles: Back and switching platforms never throw away a
  // typed username, league id, preview or the open account form.
  const [visited, setVisited] = useState<ConnectPlatformKey[]>(() => {
    const opened = platform ? [platform] : [];
    // The hero's Sleeper field is always mounted (hidden behind another platform's step), so a typed name survives a detour.
    return (hero || onboarding) && !opened.includes("sleeper") ? ["sleeper", ...opened] : opened;
  });
  // Hero: the Sleeper step is listing leagues to pick from (the card's title and the links step aside).
  const [sleeperPicking, setSleeperPicking] = useState(false);
  // Each step registers what its Back does (one step back inside it); with none, Back returns to the platforms.
  const stepBacks = useRef<Partial<Record<ConnectPlatformKey, (() => void) | null>>>({});
  // Onboarding: a platform that is mid-way through its own steps (the league list, the ID steps) shows a Back link and hides the tiles.
  const [innerStep, setInnerStep] = useState<Partial<Record<ConnectPlatformKey, boolean>>>({});
  const stepBackFor = (key: ConnectPlatformKey) => (back: (() => void) | null) => {
    stepBacks.current[key] = back;
    if (hero && key === "sleeper") setSleeperPicking(back !== null);
    if (onboarding) setInnerStep((current) => (Boolean(current[key]) === (back !== null) ? current : { ...current, [key]: back !== null }));
  };
  const choose = (key: ConnectPlatformKey | null) => {
    if (key) trackConnectPlatform(importProviderOf(key));
    setPlatform(key);
    setHelpOpen(false);
    if (key) setVisited((current) => (current.includes(key) ? current : [...current, key]));
  };

  const step = (key: ConnectPlatformKey) => {
    const label = connectPlatformLabel(key);
    const active = platform === key;
    if (hero && key === "sleeper") {
      // The hero's own card: no Back/badge header. The field is the page's answer; the other platforms are links under it.
      return (
        <div key={key} data-landing-connect="" hidden={platform !== null} data-testid="connect-step">
          <HeroCard title={sleeperPicking ? null : undefined}>
            <SleeperUsernameImport
              hero
              onLeagueChosen={onLeagueChosen}
              sampleCtaBelow={sampleCtaBelow}
              onStartSession={onStartSession}
              onStepBackChange={stepBackFor(key)}
            />
          </HeroCard>
          {sleeperPicking ? null : <HeroLinks onPlatform={(next) => { trackConnectCta("platform_link"); choose(next); }} onSignIn={onSignInClick} />}
        </div>
      );
    }
    if (onboarding) {
      const current = platform ?? "sleeper";
      return (
        <div key={key} className="flex flex-col gap-3" data-testid="connect-step" hidden={current !== key}>
          {innerStep[key] ? (
            <button
              type="button"
              onClick={() => stepBacks.current[key]?.()}
              aria-label={CONNECT_STEP_BACK_LABEL}
              className="tap-link flex items-center self-start text-sm font-bold"
              style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }}
            >
              <span aria-hidden="true"><Icon name="arrow-left" size="md" /></span>&nbsp;{CONNECT_STEP_BACK_LABEL}
            </button>
          ) : null}
          {key === "sleeper" ? (
            <SleeperUsernameImport onLeagueChosen={onLeagueChosen} sampleCtaBelow={sampleCtaBelow} onStartSession={onStartSession} onStepBackChange={stepBackFor(key)} submitLabel={submitLabel} />
          ) : (
            <EspnImportForm platform={key} onLeagueChosen={onLeagueChosen} onStepBackChange={stepBackFor(key)} onUseSleeper={() => choose("sleeper")} />
          )}
        </div>
      );
    }
    return (
      <div key={key} className={`flex flex-col gap-3${hero ? " lv4-card onboarding-glass" : ""}`} data-testid="connect-step" hidden={!active}>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => (stepBacks.current[key] ? stepBacks.current[key]?.() : choose(null))}
            aria-label={CONNECT_STEP_BACK_LABEL}
            className="tap-link flex shrink-0 items-center text-sm font-bold"
            style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }}
          >
            <span aria-hidden="true"><Icon name="arrow-left" size="md" /></span>&nbsp;{CONNECT_STEP_BACK_LABEL}
          </button>
          <span className="flex min-w-0 flex-1 items-center justify-center gap-2">
            <PlatformBadge platform={key} size={28} />
            <span className="truncate font-bold" style={{ color: "var(--color-text-primary)" }}>
              {label}
            </span>
          </span>
          <InfoToggle open={active && helpOpen} onToggle={() => setHelpOpen((v) => !v)} label={`About ${label}`} />
        </div>
        {active && helpOpen ? (
          <div
            className="glass-input flex flex-col gap-1 px-3 py-3 text-xs motion-in"
            data-motion="in"
            style={{ borderLeft: "var(--border-width-semantic) solid var(--color-accent)", color: "var(--color-text-secondary)" }}
          >
            {key === "sleeper" ? <SleeperHelp /> : <PlatformHelp platform={key} />}
          </div>
        ) : null}
        {key === "sleeper" ? (
          <SleeperUsernameImport onLeagueChosen={onLeagueChosen} sampleCtaBelow={sampleCtaBelow} onStartSession={onStartSession} onStepBackChange={stepBackFor(key)} />
        ) : (
          <EspnImportForm platform={key} onLeagueChosen={onLeagueChosen} onStepBackChange={stepBackFor(key)} onUseSleeper={() => choose("sleeper")} />
        )}
      </div>
    );
  };

  if (hero) return <div data-testid="connect-hero-form">{visited.map((key) => step(key))}</div>;

  if (onboarding) {
    const current = platform ?? "sleeper";
    return (
      <div className="flex flex-col gap-3" data-testid="connect-onboarding-form">
        {innerStep[current] ? null : (
          <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0" aria-label="Platform" data-testid="connect-platform-tiles">
            {CONNECT_PLATFORMS.map((p) => (
              <li key={p.key} className="flex">
                <button
                  type="button"
                  onClick={() => choose(p.key)}
                  aria-pressed={current === p.key}
                  aria-label={`${p.label}, ${p.hint}`}
                  className={`connect-tile glass-surface flex w-full flex-col items-center gap-1 px-2 py-2 text-center${current === p.key ? " connect-tile--on" : ""}`}
                  style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-primary)" }}
                >
                  <PlatformBadge platform={p.key} size={32} />
                  <span className="text-sm font-bold">{p.label}</span>
                  <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    {p.hint}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {visited.map((key) => step(key))}
      </div>
    );
  }

  return (
    <>
      {visited.map((key) => step(key))}
      <div className="flex flex-col gap-3" data-testid="connect-tiles" hidden={platform !== null}>
        <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0">
          {CONNECT_PLATFORMS.map((p) => (
            <li key={p.key} className="flex">
              <button
                type="button"
                onClick={() => choose(p.key)}
                aria-label={`${p.label}, ${p.hint}`}
                className="glass-surface flex w-full flex-col items-center gap-1 px-2 py-3 text-center"
                style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-primary)" }}
              >
                <PlatformBadge platform={p.key} size={40} />
                <span className="text-sm font-bold">{p.label}</span>
                <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  {p.hint}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="m-0 text-center text-xs" style={{ color: "var(--color-text-muted)" }}>
          {CONNECT_TRUST_LINE}
        </p>
        <SampleLeagueButton surface="connect_step" variant="secondary" />
        {accountSlot ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              aria-expanded={accountOpen}
              onClick={() => setAccountOpen(!accountOpen)}
              className="tap-link self-center text-sm font-bold"
              style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-secondary)" }}
            >
              {CONNECT_ACCOUNT_LABEL}
            </button>
            {accountOpen ? accountSlot : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

/** Sleeper's help (behind the info icon): what it is, where the username lives, and the free-signup link. */
function SleeperHelp() {
  return (
    <>
      <p className="m-0">{CONNECT_WHAT_IS_SLEEPER}</p>
      <p className="m-0">{CONNECT_FIND_USERNAME}</p>
      <p className="m-0">
        Don&apos;t have a Sleeper league yet?{" "}
        <a href="https://sleeper.com" target="_blank" rel="noreferrer" className="font-bold underline" style={{ color: "var(--color-accent)" }}>
          Create a free one at sleeper.com
        </a>
        .
      </p>
    </>
  );
}

/** The leagues that were not saved, each with its reason. */
function NotSavedList({ failed }: { failed: SaveOutcome[] }) {
  return (
    <div role="alert" className="flex flex-col gap-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
      {failed.map((f) => (
        <p key={f.leagueId}>
          <strong>{f.leagueName}</strong> was not saved. {saveFailureMessage(f.reason ?? undefined)}
        </p>
      ))}
    </div>
  );
}

/** The lines shown while a lookup runs: at once, and a second one once it is slow (lib/connectChecking.ts, shared with the app). */
function useCheckingLines(checking: boolean): string[] {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!checking) return;
    const timer = window.setTimeout(() => setSlow(true), CONNECT_CHECKING_SLOW_MS);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [checking]);
  return connectCheckingLines(checking, slow ? CONNECT_CHECKING_SLOW_MS : 0);
}

function SleeperUsernameImport({
  onLeagueChosen,
  sampleCtaBelow,
  onStartSession,
  onStepBackChange,
  hero = false,
  submitLabel,
}: {
  /** Onboarding: the main button's wording ("Connect Sleeper"). Default: CONNECT_PRIMARY_LABEL. */
  submitLabel?: string;
  /** The front page's card: the field, help and button come from LandingHeroCard, with the same handlers. */
  hero?: boolean;
  onLeagueChosen: (leagueId: string, leagueName: string) => void;
  sampleCtaBelow: boolean;
  onStartSession?: () => void;
  /** What the step header's Back does here: from the list of found leagues back to the username (typed text kept); null on the first step. */
  onStepBackChange?: (back: (() => void) | null) => void;
}) {
  const { signInAsGuest, session, isGuest } = useAuth();
  // The plan's spots and what uses them (archived leagues included): said before anything is picked, never only after Connect.
  const { slots, reload: reloadSlots } = useLeagueSlots();
  const [swapping, setSwapping] = useState(false);
  const [swapError, setSwapError] = useState<string | null>(null);
  // Hero: whatever was typed before this form was ready (lib/landingHeroField.ts).
  const [username, setUsername] = useState(() => (hero ? readLandingDraft().value : ""));
  const [status, setStatus] = useState<"idle" | "loading" | "saving" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const checkingLines = useCheckingLines(status === "loading");
  // Structured error from lib/sleeperConnectErrors (the single copy source):
  // user_not_found / no_leagues / network each get their own guidance, plus
  // the sample-league and "no Sleeper account yet" paths (onboarding audit,
  // 2026-10-18; connect-failure analytics, 2026-10).
  const [connectError, setConnectError] = useState<SleeperConnectError | null>(null);
  // The lookup error is about the username box (a network failure is not: it has its own Try again strip and the name may be fine).
  const usernameError = useFieldError(connectError ? (connectError.kind === "network" ? null : connectError.message) : message);
  const [leagues, setLeagues] = useState<SleeperLeagueSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  // The last lookup answered for only one of the two seasons: offer "Check again" beside the note.
  const [partial, setPartial] = useState(false);
  const picking = leagues.length > 0;
  // From the list of found leagues back to the username (what was typed stays).
  const backToUsername = () => {
    setLeagues([]);
    setSelected([]);
    setPartial(false);
    setMessage(null);
    setStatus("idle");
  };
  useLayoutEffect(() => {
    if (!onStepBackChange) return;
    onStepBackChange(picking ? backToUsername : null);
    return () => onStepBackChange(null);
    // backToUsername only calls state setters, which never change.
  }, [picking, onStepBackChange]);
  // Set once a save reports the server is warming the league's first-load
  // data; shows real progress until it is ready, then continues.
  const [warming, setWarming] = useState<{ leagueId: string; name: string } | null>(null);

  // Set when some leagues saved and others did not (not the plan cap): the outcomes, and the league that opens on Continue.
  const [partialSave, setPartialSave] = useState<{ outcomes: SaveOutcome[]; open: { leagueId: string; leagueName: string; warming: boolean } } | null>(null);
  // Set when the server refuses a save because the plan's league cap is hit. `open` is the league that DID save (if any), `failed` the ones
  // that did not save for another reason.
  const [atCap, setAtCap] = useState<{ open: { leagueId: string; leagueName: string } | null; failed?: SaveOutcome[] } | null>(null);

  // Returns false (and never opens the league) unless the server saved it.
  const finishSave = (saved: SaveLeagueResponse): boolean => {
    if (isSaveFailure(saved)) {
      if (saved?.reason === "at_cap") {
        setStatus("idle");
        setAtCap({ open: null });
      } else {
        setStatus("error");
        setMessage(saveFailureMessage(saved?.reason));
      }
      trackImportFailed("sleeper", saved?.reason || "unavailable");
      return false;
    }
    void redeemWaitingReferral(isGuest); // a Sleeper league is now saved: a waiting invite code can count (the server decides)
    return true;
  };

  const continueAfterSave = (saved: SaveLeagueResponse, leagueId: string, name: string) => {
    if (saved?.warming) {
      setWarming({ leagueId, name });
      return;
    }
    onLeagueChosen(leagueId, name);
  };

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const clean = username.trim();
    if (!clean || status === "loading" || status === "saving") return;

    setStatus("loading");
    setMessage(null);
    setConnectError(null);
    setPartial(false);
    setLeagues([]);
    // Mirrors app.py's load_leagues_for_username, which fires this on every
    // lookup attempt (once per session) regardless of outcome -- this is
    // the "attempted a Sleeper connect" signal, not "succeeded".
    trackImportStarted("sleeper");
    if (hero) trackConnectCta("hero");

    try {
      if (!session) {
        onStartSession?.();
        const { error } = await signInAsGuest();
        if (error) {
          setStatus("error");
          setMessage(error);
          trackImportFailed("sleeper", "guest_session_failed");
          return;
        }
      }

      const result = await api.lookupSleeperLeagues(clean);
      if (result.ok) {
        trackLeaguesFound(result.leagues.length);
        // Mirrors app.py: the username itself resolved on Sleeper's side
        // (even a zero-leagues account counts here, same as lookup.status
        // "ok" or "no_leagues" there) -- this is identity resolution, not
        // league selection, so it fires before the leagues.length check.
        trackFeatureUse("sleeper_connected");
      }
      if (!result.ok || result.leagues.length === 0) {
        setStatus("error");
        setConnectError(
          describeSleeperConnectError({
            status: result.ok ? "no_leagues" : result.status,
            username: clean,
            serverMessage: result.message,
          }),
        );
        // A name that resolved but has no leagues is a failed connect too, as in the app (2027-01-01: the web did not log it).
        trackImportFailed("sleeper", result.ok ? "no_leagues" : result.status || "unavailable");
        return;
      }

      // Link the username so the Dashboard's roster-resolution (GET
      // .../dashboard -> _resolve_my_roster) can find "my roster" by
      // owner_id once a league is opened (see POST /v1/me/link-sleeper's
      // docstring for why this step exists).
      await api.linkSleeperUsername(clean);

      // One league, but every spot is used and it is not saved yet: show the choice (open, replace, upgrade) instead of saving into a wall.
      if (result.leagues.length === 1 && !needsReplace(slots, [result.leagues[0].league_id])) {
        const only = result.leagues[0];
        const saved = await api.saveLeague({ leagueId: only.league_id, sleeperUsername: clean, leagueName: only.name, makeDefault: true });
        if (finishSave(saved)) {
          // once_key scoped by leagueId (trackFeatureUse's default dedupe),
          // matching app.py's set_selected_league: once_key=selected_league_id.
          trackImportCompleted("sleeper", only.league_id);
          // Stays "loading" (the button is busy) until the route changes: a second tap must not save the league again.
          continueAfterSave(saved, only.league_id, only.name);
        }
        return;
      }

      setLeagues(result.leagues);
      setSelected(defaultLeagueSelection(result.leagues));
      // One season's lookup failed: the list may be missing leagues. Say so above the Connect button; searching again retries.
      if (result.partial && result.partial_message) {
        setMessage(result.partial_message);
        setPartial(true);
      }
      setStatus("idle");
    } catch (error) {
      setStatus("error");
      if (isConnectivityFailure(error)) {
        setConnectError(describeSleeperConnectError({ status: "network", username: clean }));
      } else {
        setMessage(toUserErrorMessage(error, "Something went wrong."));
      }
      trackImportFailed("sleeper", "exception", error);
    }
  };

  // Saves the given leagues one after the other, newest season first.
  const saveEach = async (list: SleeperLeagueSummary[]): Promise<SaveOutcome[]> => {
    const outcomes: SaveOutcome[] = [];
    for (const league of list) {
      try {
        const saved = await api.saveLeague({ leagueId: league.league_id, sleeperUsername: username.trim(), leagueName: league.name });
        if (isSaveFailure(saved)) {
          outcomes.push({ leagueId: league.league_id, leagueName: league.name, ok: false, reason: saved?.reason || "unavailable" });
          trackImportFailed("sleeper", saved?.reason || "unavailable");
        } else {
          outcomes.push({ leagueId: league.league_id, leagueName: league.name, ok: true, warming: Boolean(saved?.warming) });
          trackImportCompleted("sleeper", league.league_id);
        }
      } catch (error) {
        outcomes.push({ leagueId: league.league_id, leagueName: league.name, ok: false, reason: error instanceof Error ? error.message : "exception" });
        trackImportFailed("sleeper", "exception", error);
      }
    }
    return outcomes;
  };

  // What to do with the outcomes of a save: the plan's cap, leagues that did not save (said by name, with a Try again for only those),
  // or open the first league that saved.
  const settleSaves = (outcomes: SaveOutcome[]) => {
    const summary = summarizeSaves(outcomes);
    const failed = retryableFailures(outcomes);
    if (summary.open) void redeemWaitingReferral(isGuest);
    // Single flight: once a league opened, "saving" stays on (button busy) until the route changes.
    if (!summary.open || summary.atCap || failed.length > 0) setStatus("idle");
    if (summary.atCap) {
      setPartialSave(null); // a second try that hits the limit shows the limit, not the old list
      setAtCap({ open: summary.open ? { leagueId: summary.open.leagueId, leagueName: summary.open.leagueName } : null, failed });
      return;
    }
    if (!summary.open) {
      setStatus("error");
      const reason = summary.failedReason ?? "";
      setMessage(reason && reason !== "exception" && !reason.includes(" ") ? saveFailureMessage(reason) : reason || "Could not open that league.");
      return;
    }
    if (failed.length > 0) {
      setPartialSave({ outcomes, open: summary.open });
      return;
    }
    setPartialSave(null);
    continueAfterSave({ ok: true, reason: "", cap: 0, warming: summary.open.warming } as SaveLeagueResponse, summary.open.leagueId, summary.open.leagueName);
  };

  // Saves every checked league, newest season first. The first that saves opens; the plan's cap never blocks the ones that did.
  const connectSelected = async () => {
    const plan = planSaves(selected, leagues);
    if (plan.length === 0) return;
    setStatus("saving");
    setMessage(null);
    settleSaves(await saveEach(plan.map((p) => p.league)));
  };

  // Try again sends only the leagues that did not save; the ones that did stay saved.
  const retryFailed = async () => {
    if (!partialSave || status === "saving") return;
    const failed = retryableFailures(partialSave.outcomes);
    const list = failed.map((f) => leagues.find((l) => l.league_id === f.leagueId)).filter((l): l is SleeperLeagueSummary => Boolean(l));
    if (list.length === 0) return;
    setStatus("saving");
    settleSaves(mergeOutcomes(partialSave.outcomes, await saveEach(list)));
  };

  // The swap: ONE save call naming the league to give up. The server checks the new league first and removes the old one only after
  // the new one saved; if that removal fails it puts everything back and says replace_failed.
  const replaceWith = async (replaceLeagueId: string, replaceName: string) => {
    const league = leagues.find((l) => l.league_id === selected[0]);
    if (!league || swapping) return;
    setSwapping(true);
    setSwapError(null);
    try {
      const saved = await api.saveLeague({
        leagueId: league.league_id,
        sleeperUsername: username.trim(),
        leagueName: league.name,
        makeDefault: true,
        replaceLeagueId,
      });
      if (isSaveFailure(saved)) {
        setSwapError(saved?.reason === "replace_failed" ? replaceFailedMessage(replaceName) : saveFailureMessage(saved?.reason));
        trackImportFailed("sleeper", saved?.reason || "unavailable");
        setSwapping(false);
        reloadSlots();
        return;
      }
      trackImportCompleted("sleeper", league.league_id);
      continueAfterSave(saved, league.league_id, league.name);
    } catch (error) {
      // No answer: the swap may or may not have happened. Re-read what is saved and say so plainly.
      setSwapError("We could not confirm that. Your leagues may have changed, so check them before trying again.");
      trackImportFailed("sleeper", "exception", error);
      setSwapping(false);
      reloadSlots();
    }
  };

  if (partialSave) {
    const failed = retryableFailures(partialSave.outcomes);
    return (
      <div className="flex flex-col gap-3" data-testid="partial-save">
        <h2 style={{ font: "var(--font-card-title)" }}>{partialSaveLine(partialSave.outcomes.filter((o) => o.ok).length, partialSave.outcomes.length)}</h2>
        <NotSavedList failed={failed} />
        <Button loading={status === "saving"} onClick={() => void retryFailed()}>Try again</Button>
        <Button variant="secondary" onClick={() => onLeagueChosen(partialSave.open.leagueId, partialSave.open.leagueName)}>Continue to {partialSave.open.leagueName}</Button>
      </div>
    );
  }

  if (atCap) {
    return (
      <div className="flex flex-col gap-3">
        <PremiumUpsellCard bare kicker="Saved leagues" upsell={LEAGUE_CAP_UPSELL} fallbackTitle={LEAGUE_CAP_UPSELL.title} fallbackBody={LEAGUE_CAP_UPSELL.body} />
        {atCap.failed?.length ? <NotSavedList failed={atCap.failed} /> : null}
        {atCap.open ? (
          <Button onClick={() => onLeagueChosen(atCap.open!.leagueId, atCap.open!.leagueName)}>Continue to {atCap.open.leagueName}</Button>
        ) : null}
      </div>
    );
  }

  if (warming) {
    return <LeagueWarmupProgress leagueId={warming.leagueId} onDone={() => onLeagueChosen(warming.leagueId, warming.name)} />;
  }

  if (leagues.length > 0) {
    // A continuing dynasty league gets a brand-new league_id every season it
    // rolls over on Sleeper, so the SAME league can legitimately appear twice
    // (once per season). Grouped by season, newest first, under a visible
    // year header so the wrong year's league is never picked by mistake.
    const groups = groupLeaguesBySeason(leagues);
    const limit = pickLimit(slots);
    const hint = pickHint(slots);
    const swapNeeded = needsReplace(slots, selected);
    const pickedName = swapNeeded ? (leagues.find((l) => l.league_id === selected[0])?.name ?? null) : null;
    return (
      <div className="flex flex-col gap-3 motion-in" data-motion="in" data-testid="league-picker">
        {hero ? (
          <button type="button" onClick={backToUsername} className="tap-link flex items-center self-start text-sm font-bold" style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }}>
            <span aria-hidden="true"><Icon name="arrow-left" size="md" /></span>&nbsp;{CONNECT_STEP_BACK_LABEL}
          </button>
        ) : null}
        <h2 style={{ font: "var(--font-card-title)" }}>
          Found {leagues.length} leagues for {username.trim()}
        </h2>
        {slots.kind === "full" ? (
          <LeagueReplacePanel
            slots={slots}
            newLeagueName={pickedName}
            busy={swapping}
            error={swapError}
            onReplace={(id, name) => void replaceWith(id, name)}
            onOpen={onLeagueChosen}
          />
        ) : null}
        {hint ? (
          <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>
            {hint}
          </span>
        ) : null}
        {groups.map((group) => (
          <SeasonLeagueGroup key={group.season} group={group} limit={limit} selected={selected} onToggle={(leagueId) => setSelected((current) => togglePick(current, leagueId, limit))} />
        ))}
        {message ? (
          <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
            {message}
          </p>
        ) : null}
        {partial ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => void handleSubmit()} data-testid="check-again">
            Check again
          </Button>
        ) : null}
        {swapNeeded || (slots.kind === "full" && selected.length === 0) ? null : (
          <Button type="button" onClick={() => void connectSelected()} disabled={selected.length === 0} loading={status === "saving"} data-testid="connect-selected">
            {connectCtaLabel(selected.length)}
          </Button>
        )}
        <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
          {CONNECT_TRUST_LINE}
        </p>
      </div>
    );
  }

  const loading = status === "loading";
  const errorBlock =
    connectError && connectError.kind === "network" ? (
      <ErrorState bare message={connectError.message} onRetry={() => void handleSubmit()} />
    ) : connectError ? (
      <div {...usernameError.error} className="flex flex-col gap-2 text-xs">
        <EmptyState title={connectError.message} subtitle={connectError.hint || undefined} />
        {connectError.offerSleeperSignup ? (
          <p className="m-0" style={{ color: "var(--color-text-secondary)" }}>
            Don&apos;t have a Sleeper account?{" "}
            <a href="https://sleeper.com" target="_blank" rel="noreferrer" className="font-bold underline" style={{ color: "var(--color-accent)" }}>
              Create a free one at sleeper.com
            </a>
            , join or start a league, then come back here.
          </p>
        ) : null}
        {connectError.offerSample && !sampleCtaBelow ? <SampleLeagueButton surface="connect_error" /> : null}
        <HelpLink context={{ topic: "connect_error", platform: "sleeper", detail: connectError.message }} />
      </div>
    ) : message ? (
      <div {...usernameError.error} className="flex flex-col gap-1 text-xs" style={{ color: "var(--color-warning)" }}>
        <p className="m-0">{message}</p>
      </div>
    ) : null;

  if (hero) {
    return (
      <HeroUsernameForm
        value={username}
        onChange={setUsername}
        onSubmit={handleSubmit}
        loading={loading}
        invalid={Boolean(usernameError.field["aria-invalid"])}
        describedBy={usernameError.field["aria-describedby"]}
        status={checkingLines}
      >
        {errorBlock}
      </HeroUsernameForm>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">
        {CONNECT_FIELD_LABEL}
        <Input value={username} onChange={(event) => setUsername(event.target.value)} placeholder={CONNECT_PLACEHOLDER} autoCapitalize="none" autoCorrect="off" {...usernameError.field} />
      </label>
      <Button type="submit" loading={loading}>
        {submitLabel ?? CONNECT_PRIMARY_LABEL}
      </Button>
      <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
        {CONNECT_TRUST_LINE}
      </p>
      <div role="status" aria-live="polite" className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="connect-status">
        {checkingLines.map((line) => (
          <p key={line} className="m-0">
            {line}
          </p>
        ))}
      </div>
      {loading ? (
        // Skeleton identity: the list that is about to appear.
        <div aria-busy="true" data-testid="connect-skeleton">
          <SkeletonRows count={2} />
        </div>
      ) : null}
      {errorBlock}
    </form>
  );
}
