"use client";

import { LeagueWarmupProgress } from "@/components/LeagueWarmupProgress";
import { useEffect, useLayoutEffect, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { trackUse } from "@/lib/analytics";
import { importProviderOf, trackImportCompleted, trackImportFailed, trackImportStarted } from "@/lib/importAnalytics";
import { api, type EspnLeaguePreviewResponse, type YahooLeagueOption } from "@/lib/api";
import { ESPN_PRIVATE_HELP_STEPS, ESPN_PRIVATE_LEAGUE_HINT, espnImportFailureResult, espnSeasonOptions, IMPORT_SEASON_AUTO } from "@/lib/leaguePlatform";
import { Button } from "@/components/Button";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { LeagueReplacePanel } from "@/components/LeagueReplacePanel";
import { useLeagueSlots } from "@/lib/useLeagueSlots";
import { needsReplace, replaceFailedMessage } from "@/lib/leagueSlots";
import { LEAGUE_CAP_UPSELL, saveFailureMessage } from "@/lib/leagueSave";
import { Input } from "@/components/Input";
import { PillRow } from "@/components/PillRow";
import { TeamAvatar } from "@/components/TeamAvatar";
import { CONNECT_ADD_LABEL, CONNECT_CONTINUE_LABEL, IMPORT_STEP_ORDER, importStepProgress, importStepTitle, type ImportStepKey } from "@/lib/connectFlow";
import { PrivateLeagueHelp } from "@/components/PrivateLeagueHelp";
import { PRIVATE_LEAGUE_TRY_AGAIN, isPrivateLeagueFailure } from "@/lib/privateLeagueHelp";
import { EspnLoginPanel, EspnLoginStatus } from "@/components/EspnLoginPanel";
import { YahooConnectStep } from "@/components/YahooConnectStep";
import { yahooNeedsConnect, yahooReasonMessage } from "@/lib/yahooConnect";
import { connectPlatformNotice } from "@/lib/connectFlow";
import { Icon } from "@/components/ui/Icon";
import { AUTH_OFFLINE_MESSAGE } from "@/lib/emailSignIn";
import { isConnectivityFailure } from "@/lib/sleeperConnectErrors";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { SettingsQuestions } from "@/components/SettingsQuestions";
import {
  SETTINGS_COPY,
  allAnswered,
  importAnswers,
  importIntro,
  initialPicks,
  questionRows,
  readOnlyLine,
  thingsToCheckTitle,
  usableCheck,
  type SettingPicks,
} from "@/lib/leagueSettingsCheck";
import { useFieldError } from "@/lib/fieldError";
import { useRadioGroup } from "@/lib/useRadioGroup";

/** A thrown request failure in plain words: a connection problem says so (same rule as the Sleeper step), never a raw error string. */
function importErrorText(error: unknown, fallback: string): string {
  if (isConnectivityFailure(error)) return AUTH_OFFLINE_MESSAGE;
  return toUserErrorMessage(error, fallback);
}

export type ImportPlatform = "espn" | "fleaflicker" | "mfl" | "yahoo";

/** Per-platform copy. Everything else about the flow is shared. */
const PLATFORM_COPY: Record<
  ImportPlatform,
  { label: string; idHelp: React.ReactNode; privateNote: string; notFound: string; placeholder: string }
> = {
  espn: {
    label: "ESPN",
    idHelp: (
      <>
        Your league ID is the number after <code>leagueId=</code> in your ESPN league&apos;s web address.
      </>
    ),
    privateNote:
      "Public league: just the ID. Private league: we'll ask you to connect your ESPN login (stored encrypted), only if needed.",
    notFound: "Enter your ESPN league ID. It's the number after leagueId= in your ESPN league's web address.",
    placeholder: "e.g. 12345678",
  },
  fleaflicker: {
    label: "Fleaflicker",
    idHelp: (
      <>
        Your league ID is the number after <code>/leagues/</code> in your Fleaflicker league&apos;s web address.
      </>
    ),
    privateNote: "Leagues that aren't viewable to the public can't be read.",
    notFound: "Enter your Fleaflicker league ID. It's the number after /leagues/ in your league's web address.",
    placeholder: "e.g. 206154",
  },
  yahoo: {
    label: "Yahoo",
    idHelp: <>Sign in with Yahoo and pick your league from your own list. No league ID needed.</>,
    privateNote: "Read-only. Yahoo leagues are private, so FantasyDesk reads them with your Yahoo sign-in.",
    notFound: "Pick one of your Yahoo leagues.",
    placeholder: "",
  },
  mfl: {
    label: "MFL",
    idHelp: (
      <>
        Your league ID is the number at the end of your MFL league&apos;s web address, like <code>/home/12345</code>.
      </>
    ),
    privateNote: "MFL leagues that need a login aren't supported yet.",
    notFound: "Enter your MFL league ID. It's the number at the end of your league's web address.",
    placeholder: "e.g. 10015",
  },
};

/** The platform's help copy (where to find the ID, what is private, what is not supported yet). Shown behind the step header's info icon. */
export function PlatformHelp({ platform }: { platform: ImportPlatform }) {
  const copy = PLATFORM_COPY[platform];
  return (
    <>
      <p className="m-0" data-testid="platform-notice">
        {connectPlatformNotice(copy.label)}
      </p>
      <p className="m-0">{copy.idHelp}</p>
      <p className="m-0">{copy.privateNote}</p>
    </>
  );
}

/**
 * ESPN half of the Connect League flow (SleeperImportForm's platform
 * choice). Public ESPN leagues only: the user enters the league ID and
 * season, sees what loaded (teams, how many players matched FantasyDesk's
 * player list, which features work for ESPN leagues today), picks their own
 * team, and saves. ESPN has no username lookup for public leagues, so the
 * team pick is how "my roster" is known later.
 *
 * Private leagues: when the preview says `private_league` and the server can
 * store a login (`can_connect`), EspnLoginPanel asks for espn_s2/SWID, proves
 * them on this league, and the preview is retried. Nothing asks for them up front.
 */
export function EspnImportForm({
  onLeagueChosen,
  platform = "espn",
  onStepBackChange,
  onUseSleeper,
}: {
  onLeagueChosen: (leagueId: string, leagueName: string) => void;
  platform?: ImportPlatform;
  /** The private-league card's "Use Sleeper instead": opens the Sleeper step of the Connect flow. */
  onUseSleeper?: () => void;
  /** Tells the step header what its Back does here: one step back inside this form, or null on the first step (Back then returns to the platforms). */
  onStepBackChange?: (back: (() => void) | null) => void;
}) {
  const copy = PLATFORM_COPY[platform];
  const { signInAsGuest, session } = useAuth();
  const seasons = espnSeasonOptions();
  const [leagueId, setLeagueId] = useState("");
  const [season, setSeason] = useState<number | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "saving">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<EspnLeaguePreviewResponse | null>(null);
  const [rosterId, setRosterId] = useState("");
  // Answers to the settings questions (lib/leagueSettingsCheck.ts); started again for every league that is looked up.
  const [picks, setPicks] = useState<SettingPicks>({});
  const [isPrivate, setIsPrivate] = useState(false);
  const [atCap, setAtCap] = useState(false);
  // The plan's spots and what uses them: when all are used this step offers open / replace / upgrade before saving.
  const { slots, reload: reloadSlots } = useLeagueSlots();
  const [canConnect, setCanConnect] = useState(false);
  const [loginSaved, setLoginSaved] = useState(false);
  // ESPN refused the saved login on the last lookup (expired, or the wrong account): say so and ask for fresh values, never "connected".
  const [loginRefused, setLoginRefused] = useState(false);
  // The ID step comes first; the season step runs the lookup; the team step is the preview.
  const [formStep, setFormStep] = useState<"id" | "season">("id");
  // The step header owns the one Back: team step -> season step -> ID step -> the platforms.
  const backKind = preview ? "team" : canConnect ? "login" : formStep === "season" ? "season" : null;
  // A layout effect, so Back changes in the same paint as the step: never a moment where it still does the last step's job.
  useLayoutEffect(() => {
    if (!onStepBackChange) return;
    onStepBackChange(
      backKind === "team"
        ? () => {
            setPreview(null);
            setMessage(null);
            setRosterId("");
            setPicks({});
          }
        : backKind === "login"
          ? () => setCanConnect(false)
          : backKind === "season"
            ? () => {
                setFormStep("id");
                setMessage(null);
              }
            : null,
    );
    return () => onStepBackChange(null);
  }, [backKind, onStepBackChange]);

  // Whether an ESPN login is already saved, so the user sees (and can remove) it.
  useEffect(() => {
    if (platform !== "espn" || !session) return;
    let live = true;
    api
      .getEspnCredentialStatus()
      .then((result) => {
        if (live && result?.ok) setLoginSaved(Boolean(result.saved));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [platform, session]);

  /** Yahoo: the user already picked a league from their own list (no league-ID field). Answers the reason when Yahoo wants a new
   * sign-in, so the step itself goes back to Connect and says it. */
  const pickYahooLeague = async (league: YahooLeagueOption): Promise<string | null> => {
    if (status !== "idle") return null;
    setStatus("loading");
    setMessage(null);
    setPreview(null);
    setRosterId("");
    trackImportStarted(importProviderOf(platform));
    try {
      const result = await api.previewYahooLeague(league.league_key);
      setStatus("idle");
      if (!result.league) {
        trackImportFailed(importProviderOf(platform), result.reason || "unavailable");
        if (yahooNeedsConnect(result.reason)) return result.reason || null;
        setMessage(yahooReasonMessage(result.reason, result.message));
        return null;
      }
      setPreview(result);
      setPicks(initialPicks(questionRows(usableCheck(result.settings_check))));
      if (!result.ok) setMessage(result.message);
    } catch (error) {
      setStatus("idle");
      setMessage(importErrorText(error, "Something went wrong."));
      trackImportFailed(importProviderOf(platform), "exception", error);
    }
    return null;
  };

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (platform === "yahoo") return; // Yahoo has no ID form: pickYahooLeague handles it
    if (status !== "idle") return; // one lookup at a time
    const clean = leagueId.trim();
    if (!/^\d{1,12}$/.test(clean)) {
      setMessage(copy.notFound);
      return;
    }
    setStatus("loading");
    setMessage(null);
    setIsPrivate(false);
    setCanConnect(false);
    setLoginRefused(false);
    setPreview(null);
    setRosterId("");
    trackImportStarted(importProviderOf(platform));
    try {
      if (!session) {
        const { error } = await signInAsGuest();
        if (error) {
          setStatus("idle");
          setMessage(error);
          trackImportFailed(importProviderOf(platform), "guest_session_failed");
          return;
        }
      }
      const result =
        platform === "espn" ? await api.previewEspnLeague(clean, season) : await api.previewImportedLeague(platform, clean, season);
      setStatus("idle");
      if (!result.league) {
        const espnPrivate = platform === "espn" && result.reason === "private_league";
        const refused = platform === "espn" && result.reason === "espn_login_rejected";
        setLoginRefused(refused);
        setIsPrivate(isPrivateLeagueFailure(platform, result.reason));
        setCanConnect((espnPrivate || refused) && Boolean(result.can_connect));
        setMessage((espnPrivate || refused) && result.can_connect ? null : espnPrivate ? ESPN_PRIVATE_LEAGUE_HINT : result.message || `That ${copy.label} league couldn't be loaded.`);
        if (platform === "espn") trackUse("league_import", "failed", { props: { result: espnImportFailureResult(result.reason) } });
        trackImportFailed(importProviderOf(platform), result.reason || "unavailable");
        return;
      }
      setPreview(result);
      setPicks(initialPicks(questionRows(usableCheck(result.settings_check))));
      if (!result.ok) {
        setMessage(result.message);
        trackImportFailed(importProviderOf(platform), result.reason || "unavailable");
      }
    } catch (error) {
      setStatus("idle");
      setMessage(importErrorText(error, "Something went wrong."));
      if (platform === "espn") trackUse("league_import", "failed", { props: { result: "espn_error" } });
      trackImportFailed(importProviderOf(platform), "exception", error);
    }
  };

  const [warming, setWarming] = useState<{ leagueId: string; name: string } | null>(null);
  /** `bestGuess`: add the league with only the answers given (no question is required). `replace`: every spot is used, so this saved league makes room. */
  const saveLeague = async (bestGuess = false, replace?: { id: string; name: string }) => {
    if (!preview?.league || !rosterId || status !== "idle") return; // single flight
    if (!bestGuess && askedRows.length > 0 && !allAnswered(askedRows, picks)) return;
    const { league_key: key, name } = preview.league;
    setStatus("saving");
    setMessage(null);
    try {
      const result = await api.saveLeague({ leagueId: key, leagueName: name, rosterId, makeDefault: true, replaceLeagueId: replace?.id, settingsAnswers: importAnswers(askedRows, picks) });
      if (!result?.ok) {
        setStatus("idle");
        if (result?.reason === "at_cap") {
          setAtCap(true);
        } else if (replace && result?.reason === "replace_failed") {
          setMessage(replaceFailedMessage(replace.name));
          reloadSlots();
        } else {
          setMessage(saveFailureMessage(result?.reason));
        }
        trackImportFailed(importProviderOf(platform), result?.reason || "unavailable");
        return;
      }
      trackImportCompleted(importProviderOf(platform), key);
      // Single flight: the button stays busy ("saving") until the route changes, so a second tap cannot save twice.
      // The server is still warming this league: show the real progress (same as the Sleeper path) before opening it cold.
      if (result.warming) {
        setWarming({ leagueId: key, name });
        return;
      }
      onLeagueChosen(key, name);
    } catch (error) {
      setStatus("idle");
      if (replace) {
        // No answer: the swap may or may not have happened, so re-read what is saved and say so plainly.
        setMessage("We could not confirm that. Your leagues may have changed, so check them before trying again.");
        reloadSlots();
      } else {
        setMessage(importErrorText(error, "Could not save that league."));
      }
      trackImportFailed(importProviderOf(platform), "exception", error);
    }
  };

  // The questions the platform could not answer, asked once the team is picked (an older server sends none: nothing is asked).
  // The message is about the league id box while that step is showing.
  const idError = useFieldError(message);
  const teamRadios = useRadioGroup((preview?.teams ?? []).findIndex((team) => team.roster_id === rosterId));
  const settingsCheck = usableCheck(preview?.settings_check);
  const askedRows = preview?.ok ? questionRows(settingsCheck) : [];

  if (warming) {
    return <LeagueWarmupProgress leagueId={warming.leagueId} onDone={() => onLeagueChosen(warming.leagueId, warming.name)} />;
  }

  if (atCap) {
    return (
      <PremiumUpsellCard bare kicker="Saved leagues" upsell={LEAGUE_CAP_UPSELL} fallbackTitle={LEAGUE_CAP_UPSELL.title} fallbackBody={LEAGUE_CAP_UPSELL.body} />
    );
  }

  if (preview?.league) {
    const diagnostics = preview.diagnostics;
    const matchedPercent = diagnostics ? Math.round(diagnostics.matched_rate * 100) : 0;
    const available = (preview.features ?? []).filter((item) => item.status === "available");
    const unavailable = (preview.features ?? []).filter((item) => item.status !== "available");
    return (
      <div className="flex flex-col gap-3">
        {platform !== "yahoo" ? <StepProgress step="team" /> : null}
        <div className="flex flex-col gap-1">
          <h2 style={{ font: "var(--font-card-title)" }}>{preview.league.name}</h2>
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            {copy.label} · {preview.league.season} season · {preview.league.team_count} teams
          </span>
        </div>
        {preview.ok ? (
          <>
            <span className="text-xs font-bold  tracking-wide" style={{ color: "var(--color-text-muted)" }}>
              {importStepTitle("team", copy.label)}
            </span>
            <div className="flex flex-col gap-2" {...teamRadios.group} aria-label={`Your ${copy.label} team`}>
              {(preview.teams ?? []).map((team, teamIndex) => {
                const selected = team.roster_id === rosterId;
                return (
                  <button
                    key={team.roster_id}
                    type="button"
                    {...teamRadios.item(teamIndex)}
                    onClick={() => setRosterId(team.roster_id)}
                    className="glass-surface flex items-center gap-3 px-3 py-2 text-left"
                    style={{
                      minHeight: "var(--touch-target-min)",
                      color: "var(--color-text-primary)",
                      borderLeft: selected ? "var(--border-width-semantic) solid var(--color-accent)" : undefined,
                    }}
                  >
                    <TeamAvatar name={team.team_name} seat={team.roster_id} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{team.team_name}</span>
                      <span className="block text-xs" style={{ color: "var(--color-text-muted)" }}>
                        {team.owner_name}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="flex shrink-0 items-center justify-center font-bold"
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: "50%",
                        border: "1px solid var(--color-border)",
                        background: selected ? "var(--color-accent)" : "transparent",
                        color: "var(--color-on-accent)",
                      }}
                    >
                      {selected ? <Icon name="check" size="sm" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        ) : null}
        {preview.ok && rosterId && askedRows.length > 0 ? (
          <section className="glass-surface flex flex-col gap-3 p-4" aria-label={thingsToCheckTitle(askedRows.length)} data-testid="import-settings-check">
            <div className="flex flex-col gap-1">
              <h3 className="m-0" style={{ font: "var(--font-card-title)" }}>
                {thingsToCheckTitle(askedRows.length)}
              </h3>
              <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
                {importIntro(settingsCheck?.platform_label || copy.label)}
              </p>
              {readOnlyLine(settingsCheck) ? (
                <p className="m-0 text-caption" style={{ color: "var(--color-text-muted)" }}>
                  {readOnlyLine(settingsCheck)}
                </p>
              ) : null}
            </div>
            <SettingsQuestions rows={askedRows} picks={picks} onChange={setPicks} disabled={status !== "idle"} />
          </section>
        ) : null}
        {/* Match details: open when the import was refused (that explanation IS the answer), tucked away when it worked. */}
        <details open={!preview.ok} className="glass-input flex flex-col gap-1 px-3 py-3 text-xs" style={{ color: "var(--color-text-secondary)" }}>
          <summary className="cursor-pointer font-bold" style={{ color: "var(--color-text-primary)" }}>
            Match details
          </summary>
          <div className="mt-2 flex flex-col gap-1">
            {diagnostics ? (
              <p className="m-0">
                {diagnostics.canonical_matched_count} of {diagnostics.total_espn_players_seen ?? diagnostics.total_players_seen} rostered players matched
                FantasyDesk&apos;s player list ({matchedPercent}%). Team defenses (D/ST) and players we don&apos;t track yet
                aren&apos;t valued.
              </p>
            ) : null}
            {diagnostics?.unmapped_players?.length ? (
              <p className="m-0">
                <strong>Left off rosters (no confident match):</strong>{" "}
                {diagnostics.unmapped_players
                  .slice(0, 12)
                  .map((player) => `${player.name}${player.position ? ` (${player.position})` : ""}`)
                  .join(", ")}
                {diagnostics.unmapped_players.length > 12 ? `, +${diagnostics.unmapped_players.length - 12} more` : ""}.
              </p>
            ) : null}
            {available.length > 0 ? (
              <p className="m-0">
                <strong>Works for {copy.label} leagues:</strong> {available.map((item) => item.feature).join(", ")}.
              </p>
            ) : null}
            {unavailable.length > 0 ? (
              <p className="m-0">
                <strong>Not available for {copy.label} leagues:</strong> {unavailable.map((item) => item.feature).join(", ")}.
              </p>
            ) : null}
            {(preview.features ?? []).some((item) => item.note) ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0" data-testid="feature-notes">
                {(preview.features ?? [])
                  .filter((item) => item.note)
                  .map((item) => (
                    <li key={item.feature}>
                      <strong>{item.feature}:</strong> {item.note}
                    </li>
                  ))}
              </ul>
            ) : null}
          </div>
        </details>
        {message ? (
          <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
            {message}
          </p>
        ) : null}
        {preview.ok && slots.kind === "full" && needsReplace(slots, [preview.league.league_key]) ? (
          <LeagueReplacePanel
            slots={slots}
            newLeagueName={rosterId ? preview.league.name : null}
            busy={status === "saving"}
            error={null}
            onReplace={(id, replaceName) => void saveLeague(true, { id, name: replaceName })}
            onOpen={onLeagueChosen}
          />
        ) : null}
        <div className="flex items-center gap-3">
          {preview.ok && !(slots.kind === "full" && needsReplace(slots, [preview.league.league_key])) ? (
            <Button
              type="button"
              onClick={() => void saveLeague()}
              disabled={!rosterId || (askedRows.length > 0 && !allAnswered(askedRows, picks))}
              loading={status === "saving"}
              style={{ alignSelf: "auto" }}
            >
              {status === "saving" ? "Saving…" : CONNECT_ADD_LABEL}
            </Button>
          ) : null}
        </div>
        {preview.ok && rosterId && askedRows.length > 0 && !(slots.kind === "full" && needsReplace(slots, [preview.league.league_key])) ? (
          <button
            type="button"
            onClick={() => void saveLeague(true)}
            disabled={status !== "idle"}
            className="self-start text-xs font-bold"
            style={{ color: "var(--color-text-muted)", minHeight: "var(--touch-target-min)" }}
          >
            {SETTINGS_COPY.guessAnyway}
          </button>
        ) : null}
      </div>
    );
  }

  if (canConnect) {
    // The login form (two cookies from a computer) stays whole, one tap below what works on a phone right away.
    return (
      <div className="flex flex-col gap-3">
        <PrivateLeagueHelp onUseSleeper={onUseSleeper} stepsOpen={loginRefused}>
          <EspnLoginPanel
            refused={loginRefused}
            leagueId={leagueId.trim()}
            season={season ?? undefined}
            onConnected={() => {
              setLoginSaved(true);
              setLoginRefused(false);
              setCanConnect(false);
              void handleSubmit();
            }}
          />
        </PrivateLeagueHelp>
      </div>
    );
  }

  if (platform === "yahoo") {
    return (
      <div className="flex flex-col gap-3">
        {message ? (
          <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
            {message}
          </p>
        ) : null}
        <YahooConnectStep onPick={pickYahooLeague} disabled={status === "loading"} />
      </div>
    );
  }

  const goToSeason = () => {
    if (!/^\d{1,12}$/.test(leagueId.trim())) {
      setMessage(copy.notFound);
      return;
    }
    setMessage(null);
    setFormStep("season");
  };

  if (formStep === "id") {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          goToSeason();
        }}
        className="flex flex-col gap-3"
      >
        <StepProgress step="id" />
        <label className="flex flex-col gap-1 text-sm">
          {importStepTitle("id", copy.label)}
          <Input
            value={leagueId}
            onChange={(event) => setLeagueId(event.target.value)}
            placeholder={copy.placeholder}
            inputMode="numeric"
            autoComplete="off"
            {...idError.field}
          />
        </label>
        {message ? (
          <p {...idError.error} className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
            {message}
          </p>
        ) : null}
        <Button type="submit">{CONNECT_CONTINUE_LABEL}</Button>
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <StepProgress step="season" />
      <div className="flex flex-col gap-1 text-sm">
        <span id="import-season-label">{importStepTitle("season", copy.label)}</span>
        <PillRow
          ariaLabel={`${copy.label} season`}
          variant="fill"
          options={[{ label: "Latest", value: IMPORT_SEASON_AUTO }, ...seasons.map((option) => ({ label: String(option), value: String(option) }))]}
          active={season === null ? IMPORT_SEASON_AUTO : String(season)}
          onSelect={(value) => setSeason(value === IMPORT_SEASON_AUTO ? null : Number(value))}
        />
      </div>
      {platform === "espn" ? (
        <EspnLoginStatus
          saved={loginSaved}
          refused={loginRefused}
          onRemoved={() => {
            setLoginSaved(false);
            setLoginRefused(false);
          }}
        />
      ) : null}
      {isPrivate && !canConnect ? (
        <PrivateLeagueHelp onUseSleeper={onUseSleeper}>
          {message && platform !== "espn" ? <p className="m-0">{message}</p> : null}
          {platform === "espn" ? (
            <ol className="m-0 flex list-decimal flex-col gap-1 pl-5" data-testid="espn-private-help">
              {ESPN_PRIVATE_HELP_STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          ) : (
            <p className="m-0">{copy.privateNote}</p>
          )}
        </PrivateLeagueHelp>
      ) : message ? (
        <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
          {message}
        </p>
      ) : null}
      {/* Under the private-league card this is the one way to ask again, so it steps back from the card's own main button. */}
      <Button type="submit" variant={isPrivate ? "secondary" : "primary"} disabled={status === "loading"}>
        {status === "loading" ? `Loading league from ${copy.label}…` : isPrivate ? PRIVATE_LEAGUE_TRY_AGAIN : CONNECT_CONTINUE_LABEL}
      </Button>
    </form>
  );
}

/** "Step 2 of 3" with three dots: the platform stepper's position. */
function StepProgress({ step }: { step: ImportStepKey }) {
  return (
    <div className="flex items-center gap-2" data-testid="import-step-progress">
      <span className="text-xs font-bold  tracking-wide" style={{ color: "var(--color-text-muted)" }}>
        {importStepProgress(step)}
      </span>
      <span aria-hidden="true" className="flex items-center gap-1">
        {IMPORT_STEP_ORDER.map((key) => (
          <span
            key={key}
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: key === step ? "var(--color-accent)" : "var(--color-border)",
            }}
          />
        ))}
      </span>
    </div>
  );
}
