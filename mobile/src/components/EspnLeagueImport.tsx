import React, { useEffect, useMemo, useState } from 'react';

import { createSingleFlight } from '../lib/latestRequest';
import { ScrollView, StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import SegmentedTabBar from './SegmentedTabBar';
import { noteRealLeagueConnected } from '../lib/bridgeOfferDevice';
import TeamAvatar from './TeamAvatar';
import Button from './Button';
import LeagueReplacePanel from './LeagueReplacePanel';
import { needsReplace, replaceFailedMessage, type LeagueSlots } from '../lib/leagueSlots';
import { IMPORT_STEP_ORDER, importStepProgress, importStepTitle, connectPlatformNotice, type ImportStepKey } from '../lib/connectFlow';
import { ApiError, api, type EspnLeaguePreviewResponse, type YahooLeagueOption } from '../lib/api';
import { OFFLINE_ERROR_MESSAGE } from '../lib/badDayCopy';
import YahooConnectStep from './YahooConnectStep';
import { yahooNeedsConnect, yahooReasonMessage } from '../lib/yahooConnect';
import { trackImport, trackUse } from '../lib/analytics';
import { ESPN_PRIVATE_HELP_STEPS, ESPN_PRIVATE_LEAGUE_HINT, ESPN_SAVE_FAILURE_COPY, espnImportFailureResult, espnSeasonOptions } from '../lib/leaguePlatform';

export type ImportPlatform = 'espn' | 'fleaflicker' | 'mfl' | 'yahoo';

/** Per-platform copy; everything else about the flow is shared. */
const PLATFORM_COPY: Record<ImportPlatform, { label: string; hint: string; notFound: string; placeholder: string }> = {
  espn: {
    label: 'ESPN',
    hint: "Your league ID is the number after leagueId= in your ESPN league's web address. Public league: just the ID. Private league: we'll ask you to connect your ESPN login (stored encrypted), only if needed.",
    notFound: "Enter your ESPN league ID. It's the number after leagueId= in your ESPN league's web address.",
    placeholder: 'e.g. 12345678',
  },
  fleaflicker: {
    label: 'Fleaflicker',
    hint: "Your league ID is the number after /leagues/ in your Fleaflicker league's web address. Leagues that aren't viewable to the public can't be read.",
    notFound: "Enter your Fleaflicker league ID. It's the number after /leagues/ in your league's web address.",
    placeholder: 'e.g. 206154',
  },
  yahoo: {
    label: 'Yahoo',
    hint: 'Sign in with Yahoo and pick your league from your own list. No league ID needed. Read-only.',
    notFound: 'Pick one of your Yahoo leagues.',
    placeholder: '',
  },
  mfl: {
    label: 'MFL',
    hint: "Your league ID is the number at the end of your MFL league's web address, like /home/12345. MFL leagues that need a login aren't supported yet.",
    notFound: "Enter your MFL league ID. It's the number at the end of your league's web address.",
    placeholder: 'e.g. 10015',
  },
};
/** The platform's help copy (platform limits + where to find the ID), shown behind the step header's info icon. */
export function platformHelpText(platform: ImportPlatform): string {
  return `${connectPlatformNotice(PLATFORM_COPY[platform].label)}\n\n${PLATFORM_COPY[platform].hint}`;
}

import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, typography, type ThemeColors, FS } from '../theme';
import Input from './Input';
import LeagueWarmupProgress from './LeagueWarmupProgress';
import { EspnLoginPanel, EspnLoginStatus } from './EspnLoginPanel';

/**
 * ESPN half of Home's "Add a league" sheet (same sheet, platform chosen at
 * the top) — mirrors web-next's EspnImportForm. Public ESPN leagues only:
 * enter the league ID and season, see what loaded and which features work
 * for ESPN leagues today, pick your own team, save. ESPN exposes no
 * username lookup for public leagues, so the team pick is how "my roster"
 * is known later. Private leagues would need the user's espn_s2/SWID
 * cookies stored on our server, so this never asks for them.
 */
export default function EspnLeagueImport({
  platform = 'espn',
  onSaved,
  onCapReached,
  onCancel,
  onTrySample,
  slots,
  onOpenLeague,
  onUpgrade,
  onManageArchived,
}: {
  /** What uses the plan's league spots: when all are used, the team step offers open / replace / upgrade before saving. */
  slots?: LeagueSlots;
  onOpenLeague?: (leagueId: string, leagueName: string) => void;
  onUpgrade?: () => void;
  onManageArchived?: () => void;
  platform?: ImportPlatform;
  onSaved: (leagueId: string, leagueName: string) => void;
  onCapReached: (cap: number) => void;
  onCancel: () => void;
  /** Opens the existing SampleLeague screen; offered next to the private-league help. */
  onTrySample?: () => void;
}) {
  const copy = PLATFORM_COPY[platform];
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const seasons = useMemo(() => espnSeasonOptions(), []);
  const [leagueId, setLeagueId] = useState('');
  const [season, setSeason] = useState(String(seasons[0]));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<EspnLeaguePreviewResponse | null>(null);
  const [rosterId, setRosterId] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [canConnect, setCanConnect] = useState(false);
  const [loginSaved, setLoginSaved] = useState(false);
  // ESPN refused the saved login on the last lookup (expired, or the wrong account): say so and ask for fresh values, never "connected".
  const [loginRefused, setLoginRefused] = useState(false);
  // The ID step comes first; the season step runs the lookup; the team step is the preview.
  const [formStep, setFormStep] = useState<'id' | 'season'>('id');
  // A just-saved league the server is still warming: show the real progress (same as the Sleeper path) before opening it cold.
  const [warming, setWarming] = useState<{ key: string; name: string } | null>(null);

  // Whether an ESPN login is already saved, so the user sees (and can remove) it.
  useEffect(() => {
    if (platform !== 'espn') return;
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
  }, [platform]);

  /** Yahoo: the user already picked a league from their own list (no league-ID field). Answers the reason when Yahoo wants a new
   * sign-in, so the step itself goes back to Connect and says it. */
  const pickYahooLeague = async (league: YahooLeagueOption): Promise<string | null> => {
    setBusy(true);
    setMessage(null);
    setPreview(null);
    setRosterId('');
    trackImport('started', platform);
    try {
      const result = await api.previewYahooLeague(league.league_key);
      if (!result.league) {
        trackImport('failed', platform, { reason: result.reason || 'unavailable' });
        if (yahooNeedsConnect(result.reason)) return result.reason || null;
        setMessage(yahooReasonMessage(result.reason, result.message));
        return null;
      }
      setPreview(result);
      if (!result.ok) setMessage(result.message);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : OFFLINE_ERROR_MESSAGE);
      trackImport('failed', platform, { reason: 'exception' });
    } finally {
      setBusy(false);
    }
    return null;
  };

  const findLeague = async () => {
    if (platform === 'yahoo') return; // Yahoo has no ID form: pickYahooLeague handles it
    const clean = leagueId.trim();
    if (!/^\d{1,12}$/.test(clean)) {
      setMessage(copy.notFound);
      return;
    }
    setBusy(true);
    setMessage(null);
    setIsPrivate(false);
    setCanConnect(false);
    setLoginRefused(false);
    setPreview(null);
    setRosterId('');
    trackImport('started', platform);
    try {
      const result =
        platform === 'espn'
          ? await api.previewEspnLeague(clean, Number(season))
          : await api.previewImportedLeague(platform, clean, Number(season));
      if (!result.league) {
        const espnPrivate = platform === 'espn' && result.reason === 'private_league';
        const refused = platform === 'espn' && result.reason === 'espn_login_rejected';
        setLoginRefused(refused);
        setIsPrivate(espnPrivate);
        setCanConnect((espnPrivate || refused) && Boolean(result.can_connect));
        setMessage((espnPrivate || refused) && result.can_connect ? null : espnPrivate ? ESPN_PRIVATE_LEAGUE_HINT : result.message || `That ${copy.label} league couldn't be loaded.`);
        if (platform === 'espn') trackUse('league_import', 'failed', { props: { result: espnImportFailureResult(result.reason) } });
        trackImport('failed', platform, { reason: result.reason || 'unavailable' });
        return;
      }
      setPreview(result);
      if (!result.ok) setMessage(result.message);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : OFFLINE_ERROR_MESSAGE);
      if (platform === 'espn') trackUse('league_import', 'failed', { props: { result: 'espn_error' } });
      trackImport('failed', platform, { reason: 'exception' });
    } finally {
      setBusy(false);
    }
  };

  const [saveFlight] = useState(() => createSingleFlight());
  const save = async (replace?: { id: string; name: string }) => {
    await saveFlight.run(() => saveOnce(replace));
  };
  const saveOnce = async (replace?: { id: string; name: string }) => {
    if (!preview?.league || !rosterId) return;
    const { league_key: key, name } = preview.league;
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.saveLeague({ leagueId: key, leagueName: name, rosterId, makeDefault: true, replaceLeagueId: replace?.id });
      trackUse('league_connect', result.ok ? 'completed' : 'failed', { props: { source_surface: platform } });
      trackImport(result.ok ? 'completed' : 'failed', platform, { reason: result.ok ? '' : result.reason, leagueId: key });
      if (result.ok) {
        void noteRealLeagueConnected();
        if (result.warming) {
          setWarming({ key, name });
          return;
        }
        onSaved(key, name);
        return;
      }
      if (result.reason === 'at_cap') {
        onCapReached(result.cap);
        return;
      }
      if (replace && result.reason === 'replace_failed') {
        setMessage(replaceFailedMessage(replace.name));
        return;
      }
      setMessage(ESPN_SAVE_FAILURE_COPY[result.reason] ?? 'Could not save that league right now. Please try again in a moment.');
    } catch (error) {
      // A swap with no answer may or may not have happened: say so plainly.
      setMessage(replace ? 'We could not confirm that. Your leagues may have changed, so check them before trying again.' : error instanceof ApiError ? error.message : OFFLINE_ERROR_MESSAGE);
    } finally {
      setBusy(false);
    }
  };

  if (warming) return <LeagueWarmupProgress leagueId={warming.key} onDone={() => onSaved(warming.key, warming.name)} />;

  if (preview?.league) {
    const diagnostics = preview.diagnostics;
    const available = (preview.features ?? []).filter((item) => item.status === 'available');
    const unavailable = (preview.features ?? []).filter((item) => item.status !== 'available');
    return (
      <View>
        {platform !== 'yahoo' ? <StepProgress step="team" styles={styles} accent={colors.accent} border={colors.border} /> : null}
        <AppText style={styles.leagueName}>{preview.league.name}</AppText>
        <AppText style={styles.meta}>
          {copy.label} · {preview.league.season} season · {preview.league.team_count} teams
        </AppText>
        {diagnostics ? (
          <AppText style={styles.hint}>
            {diagnostics.canonical_matched_count} of {diagnostics.total_espn_players_seen ?? diagnostics.total_players_seen} rostered players matched
            FantasyDesk's player list ({Math.round(diagnostics.matched_rate * 100)}%). Team defenses (D/ST) and players
            we don't track yet aren't valued.
          </AppText>
        ) : null}
        {diagnostics?.unmapped_players?.length ? (
          <AppText style={styles.hint}>
            Left off rosters (no confident match):{' '}
            {diagnostics.unmapped_players
              .slice(0, 12)
              .map((player) => `${player.name}${player.position ? ` (${player.position})` : ''}`)
              .join(', ')}
            {diagnostics.unmapped_players.length > 12 ? `, +${diagnostics.unmapped_players.length - 12} more` : ''}.
          </AppText>
        ) : null}
        {preview.ok ? (
          <>
            <AppText style={styles.kicker}>{importStepTitle('team', copy.label)}</AppText>
            <ScrollView style={styles.teamList} keyboardShouldPersistTaps="handled">
              {(preview.teams ?? []).map((team) => {
                const selected = team.roster_id === rosterId;
                return (
                  <PressableScale
                    key={team.roster_id}
                    style={styles.teamRow}
                    onPress={() => setRosterId(team.roster_id)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                  >
                    <TeamAvatar avatarId={null} name={team.team_name} size={36} style={styles.teamAvatar} />
                    <View style={styles.teamText}>
                      <AppText style={styles.teamName}>
                        {team.team_name}
                      </AppText>
                      <AppText style={styles.meta}>{team.owner_name}</AppText>
                    </View>
                    <Ionicons
                      name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                      size={20}
                      color={selected ? colors.accent : colors.textTertiary}
                    />
                  </PressableScale>
                );
              })}
            </ScrollView>
          </>
        ) : null}
        {available.length > 0 || unavailable.length > 0 ? (
          <View style={styles.featureCard}>
            {available.length > 0 ? (
              <AppText style={styles.featureText}>
                <AppText style={styles.featureStrong}>Works for {copy.label} leagues: </AppText>
                {available.map((item) => item.feature).join(', ')}.
              </AppText>
            ) : null}
            {unavailable.length > 0 ? (
              <AppText style={styles.featureText}>
                <AppText style={styles.featureStrong}>Not available for {copy.label} leagues: </AppText>
                {unavailable.map((item) => item.feature).join(', ')}.
              </AppText>
            ) : null}
          </View>
        ) : null}
        {preview.ok && slots?.kind === 'full' && needsReplace(slots, [preview.league.league_key]) ? (
          <LeagueReplacePanel
            slots={slots}
            newLeagueName={rosterId ? preview.league.name : null}
            busy={busy}
            error={null}
            onReplace={(id, name) => void save({ id, name })}
            onOpen={(id, name) => onOpenLeague?.(id, name)}
            onUpgrade={() => onUpgrade?.()}
            onManageArchived={() => onManageArchived?.()}
          />
        ) : null}
        {message ? <AppText style={styles.error}>{message}</AppText> : null}
        <View style={styles.actions}>
          <Button
            label="Back"
            variant="ghost"
            disabled={busy}
            onPress={() => {
              setPreview(null);
              setMessage(null);
              setRosterId('');
            }}
          />
          {preview.ok && !(slots?.kind === 'full' && needsReplace(slots, [preview.league.league_key])) ? <Button label="Add league" loading={busy} disabled={!rosterId} onPress={() => void save()} /> : null}
        </View>
      </View>
    );
  }

  if (canConnect) {
    return (
      <View>
        <EspnLoginPanel
          refused={loginRefused}
          leagueId={leagueId.trim()}
          season={Number(season)}
          onConnected={() => {
            setLoginSaved(true);
            setLoginRefused(false);
            setCanConnect(false);
            void findLeague();
          }}
        />
        <View style={styles.actions}>
          <Button label="Use a different league" variant="ghost" onPress={() => setCanConnect(false)} />
        </View>
      </View>
    );
  }

  if (platform === 'yahoo') {
    return (
      <View>
        {message ? <AppText style={styles.error}>{message}</AppText> : null}
        <YahooConnectStep onPick={pickYahooLeague} disabled={busy} />
        <View style={styles.actions}>
          <Button label="Cancel" variant="ghost" onPress={onCancel} disabled={busy} />
        </View>
      </View>
    );
  }

  const goToSeason = () => {
    if (!/^\d{1,12}$/.test(leagueId.trim())) {
      setMessage(copy.notFound);
      return;
    }
    setMessage(null);
    setFormStep('season');
  };

  if (formStep === 'id') {
    return (
      <View>
        <StepProgress step="id" styles={styles} accent={colors.accent} border={colors.border} />
        <AppText style={styles.kicker}>{importStepTitle('id', copy.label)}</AppText>
        <Input
          style={styles.input}
          value={leagueId}
          onChangeText={setLeagueId}
          placeholder={copy.placeholder}
          keyboardType="number-pad"
          autoCorrect={false}
          editable={!busy}
          onSubmitEditing={goToSeason}
          returnKeyType="next"
          maxLength={12}
        />
        {message ? <AppText style={styles.error}>{message}</AppText> : null}
        <Button label="Next" onPress={goToSeason} />
        <View style={styles.actions}>
          <Button label="Cancel" variant="ghost" onPress={onCancel} />
        </View>
      </View>
    );
  }

  return (
    <View>
      <StepProgress step="season" styles={styles} accent={colors.accent} border={colors.border} />
      <AppText style={styles.kicker}>{importStepTitle('season', copy.label)}</AppText>
      <SegmentedTabBar<string>
        options={seasons.map((option) => ({ key: String(option), label: String(option) }))}
        active={season}
        onChange={setSeason}
      />
      {platform === 'espn' ? (
        <EspnLoginStatus
          saved={loginSaved}
          refused={loginRefused}
          onRemoved={() => {
            setLoginSaved(false);
            setLoginRefused(false);
          }}
        />
      ) : null}
      {message ? <AppText style={styles.error}>{message}</AppText> : null}
      {isPrivate && !canConnect ? (
        <View testID="espn-private-help">
          {ESPN_PRIVATE_HELP_STEPS.map((step, index) => (
            <AppText key={step} style={styles.featureText}>{`${index + 1}. ${step}`}</AppText>
          ))}
          {onTrySample ? (
            <Button label="Try a sample league" variant="ghost" onPress={onTrySample} />
          ) : null}
        </View>
      ) : null}
      {isPrivate ? (
        <Button label="Try again" variant="ghost" onPress={() => void findLeague()} disabled={busy} accessibilityLabel="Retry" />
      ) : null}
      <View style={styles.actions}>
        <Button
          label="Change league ID"
          variant="ghost"
          onPress={() => {
            setFormStep('id');
            setMessage(null);
          }}
          disabled={busy}
        />
        <Button label="Find league" loading={busy} onPress={() => void findLeague()} />
      </View>
    </View>
  );
}

/** "Step 2 of 3" with three dots: the platform stepper's position. */
function StepProgress({ step, styles, accent, border }: { step: ImportStepKey; styles: ReturnType<typeof createStyles>; accent: string; border: string }) {
  return (
    <View style={styles.progress} testID="import-step-progress">
      <AppText style={styles.kicker}>{importStepProgress(step)}</AppText>
      {IMPORT_STEP_ORDER.map((key) => (
        <View key={key} style={[styles.dot, { backgroundColor: key === step ? accent : border }]} />
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    hint: { fontSize: FS.label, color: colors.textSecondary, marginBottom: spacing.md, lineHeight: 18 },
    input: { marginBottom: spacing.md },
    kicker: {
      ...typography.kicker,
      color: colors.textTertiary,
      marginBottom: spacing.xs,
      marginTop: spacing.sm,
    },
    leagueName: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
    meta: { fontSize: FS.label, color: colors.textSecondary, marginTop: 2, marginBottom: spacing.xs },
    teamList: { maxHeight: 220 },
    teamRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    teamText: { flex: 1, marginRight: spacing.sm },
    teamAvatar: { marginRight: spacing.sm },
    progress: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
    dot: { width: 6, height: 6, borderRadius: 3 },
    teamName: { fontSize: FS.bodyLg, fontWeight: '600', color: colors.textPrimary },
    featureCard: {
      marginTop: spacing.md,
      padding: spacing.md,
      gap: spacing.xs,
      borderRadius: radii.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    featureText: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 19 },
    featureStrong: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary },
    error: { fontSize: FS.label, color: colors.danger, marginTop: spacing.sm, marginBottom: spacing.md, lineHeight: 18 },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.md },
  });
}
