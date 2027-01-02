import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import CompactModule from './CompactModule';
import ConfirmInPlace from './ConfirmInPlace';
import Icon from './Icon';
import Menu from './Menu';
import EmptyState from './EmptyState';
import { FriendGlyph, GlyphWell } from './friends/FriendGlyph';
import SectionHeading from './SectionHeading';
import { Sheet } from './Sheet';
import SegmentedTabBar from './SegmentedTabBar';
import { SimTeamLogo } from './SimTeamIdentity';
import Tag from './Tag';
import ToneBadge from './ToneBadge';
import { ListRow, Surface } from './kit';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { useThemeMode } from '../context/ThemeModeContext';
import type { FriendGlyphName } from '../lib/friendGlyphs';
import { GAUNTLET_PATH } from '../lib/simGauntlet';
import { simCanManageGames, simFreeSeasonLine, simGameDeletePrompt, simGameLiteLine, simSetupBody, type SimGameCreateBody, type SimGameLite, type SimGameOptionsResponse, type SimSetupState } from '../lib/simGame';
import { SkeletonPlayerRow, SkeletonTile } from './Skeleton';
import { HOME_LIST_TITLE, HOME_PLAY_TITLE, HOME_SEE_ALL, HOME_SEE_LESS, HOME_TURN_TITLE, simHomeModel, type HomeIcon, type HomeSources, type HomeTag, type HomeTarget, type HomeTile, type HomeTileKey } from '../lib/simHomePage';
import { simHubEmptyHint, simHubMode, simHubPresetChips, simHubPresets, type SimPresetId } from '../lib/simHubPresets';
import { disabledOpacity, spacing, type ThemeColors, FS } from '../theme';

/**
 * The Fantasy Sim home (the approved picture "Sim home"), native twin of web-next/src/components/SimHub.tsx: three parts. "Your turn" appears
 * only when something waits for you; "Play" is the tiles (Daily Season, Ranked, Friends leagues, Solo game, and the Gauntlet while its season is
 * open, each only when the server has it on); "Your leagues and games" is one list with a tag (Friends, Ranked, Solo) and See all past a
 * handful. With every switch off the page is the Solo tile and the saved games, so nothing anybody can reach today is lost. What is on, and
 * what waits, comes from lib/simHomePage.ts (byte-identical twin). The people icon sits in the header (GmGameScreen).
 */
export default function SimHub({
  games,
  options,
  block,
  isPremium,
  managing,
  deletingId,
  creating,
  home,
  renderDaily,
  onNavigate,
  onManage,
  onGoPro,
  onOpen,
  onDelete,
  onStart,
  onCustomize,
  onCheckIn,
}: {
  games: SimGameLite[];
  options: SimGameOptionsResponse | null;
  /** Why New game is unavailable (the save limit), or null. */
  block: string | null;
  isPremium: boolean | undefined;
  managing: boolean;
  deletingId: string | null;
  creating: boolean;
  /** What the server has switched on and what it said about your leagues, as far as it has answered. */
  home: HomeSources;
  /** The Daily Season card (it starts, continues or shows the board), drawn in a sheet when its tile is tapped. */
  renderDaily?: (close: () => void) => ReactNode;
  /** Web-style paths ("/sim-leagues/ID", "/sim-lobby/CODE", "/sim-gauntlet"); the screen maps them to its own routes. */
  onNavigate: (path: string) => void;
  onManage: () => void;
  onGoPro: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<boolean>;
  onStart: (body: SimGameCreateBody) => void;
  onCustomize: (seed: SimSetupState) => void;
  /** "I'm here" on a missed-week item: sends the league's check_in (the screen says how it went and clears the item). */
  onCheckIn?: (leagueId: string, week: number) => Promise<void>;
}) {
  const [checkingIn, setCheckingIn] = useState<string | null>(null);
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const mode = simHubMode(games.length);
  const presetNames = useMemo(() => simHubPresets(options), [options]);
  const first = mode === 'first';
  const model = useMemo(() => simHomeModel(games, home, expanded), [games, home, expanded]);

  const go = (target: HomeTarget) => {
    if (target.type === 'here') {
      if (!onCheckIn) onNavigate(`/sim-leagues/${encodeURIComponent(target.id)}`);
      else if (checkingIn === null) {
        setCheckingIn(target.id);
        void onCheckIn(target.id, target.week).finally(() => setCheckingIn(null));
      }
    } else if (target.type === 'game') onOpen(target.id);
    else if (target.type === 'league') onNavigate(`/sim-leagues/${encodeURIComponent(target.id)}`);
    else if (target.type === 'trades') onNavigate(`/sim-leagues/${encodeURIComponent(target.id)}/trades`);
    else if (target.type === 'lineup') onNavigate(`/sim-leagues/${encodeURIComponent(target.id)}/lineup`);
    else onNavigate(`/sim-lobby/${encodeURIComponent(target.code)}`);
  };
  const press = (key: HomeTileKey) => {
    if (key === 'daily') setDailyOpen(true);
    else if (key === 'ranked') onNavigate('/sim-leagues');
    else if (key === 'friends') onNavigate('/sim-lobby');
    else if (key === 'gauntlet') onNavigate(GAUNTLET_PATH);
    else setSheetOpen(true);
  };

  const turn = model.turn.length ? (
    <View style={styles.section} accessibilityLabel={HOME_TURN_TITLE} testID="sim-turn">
      <SectionHeading title={HOME_TURN_TITLE} />
      <Surface variant="primary" padding="none">
        {model.turn.map((item) => (
          <View key={item.key} style={styles.turnRow}>
            <SimTeamLogo name={item.crest.name} seat={item.crest.seat} size="row" />
            <View style={styles.grow}>
              <AppText style={styles.rowName} numberOfLines={1}>{item.title}</AppText>
              <AppText style={styles.muted}>{item.line}</AppText>
            </View>
            <Button label={item.button} size="sm" loading={item.target.type === 'here' && checkingIn === item.target.id} accessibilityLabel={`${item.button}: ${item.title}`} onPress={() => go(item.target)} />
          </View>
        ))}
      </Surface>
    </View>
  ) : null;

  // A switch that has not answered keeps its tile's place (after the screen's short wait), so the tiles after it do not jump when it lands.
  const held = (key: HomeTileKey): boolean =>
    key === 'daily' ? home.daily.status === 'pending' : key === 'ranked' ? home.ranked.status === 'pending' : key === 'friends' ? home.lobbies.status === 'pending' : key === 'gauntlet' ? home.gauntlet.status === 'pending' : false;
  const placed = (['daily', 'ranked', 'friends', 'solo', 'gauntlet'] as HomeTileKey[]).flatMap((key): { key: HomeTileKey; tile: HomeTile | null }[] => {
    if (held(key)) return [{ key, tile: null }];
    const tile = model.tiles.find((t) => t.key === key);
    return tile ? [{ key, tile }] : [];
  });
  const listHeld = home.leagues.status === 'pending' || home.myLobbies.status === 'pending';
  const tiles = (
    <View style={styles.section} accessibilityLabel={HOME_PLAY_TITLE} testID="sim-play">
      <SectionHeading title={HOME_PLAY_TITLE} />
      <View style={styles.grid}>
        {placed.map(({ key, tile }, i) => {
          const wide = placed.length === 1 || (i === placed.length - 1 && placed.length % 2 === 1);
          return tile ? (
            <PlayTile key={key} tile={tile} wide={wide} disabled={key === 'solo' && (Boolean(block) || creating)} busy={key === 'solo' && creating} onPress={() => press(key)} />
          ) : (
            <SkeletonTile key={key} wide={wide} />
          );
        })}
      </View>
    </View>
  );

  const blockNode = block ? (
    <View style={styles.tight}>
      <AppText style={styles.body} testID="new-game-block">{block}</AppText>
      <View style={styles.wrapRow}>
        {isPremium === false ? <Button label="Go Pro" variant="primary" size="sm" onPress={onGoPro} /> : null}
        {simCanManageGames(isPremium) ? <Button label="Manage games / delete one" variant="secondary" size="sm" onPress={onManage} /> : null}
      </View>
    </View>
  ) : null;

  const list = (
    <View style={styles.section} accessibilityLabel={HOME_LIST_TITLE} testID="sim-list">
      <SectionHeading
        title={HOME_LIST_TITLE}
        right={model.hasMore ? <Button label={expanded ? HOME_SEE_LESS : HOME_SEE_ALL} variant="ghost" size="sm" expanded={expanded} onPress={() => setExpanded((v) => !v)} /> : undefined}
      />
      {model.rows.length === 0 && listHeld ? (
        <Surface padding="none"><SkeletonPlayerRow tier="card" /></Surface>
      ) : model.rows.length === 0 ? (
        <EmptyState title="No games yet" subtitle={simHubEmptyHint(presetNames)} />
      ) : (
        <>
          {managing ? <AppText style={styles.muted}>Open the menu on a game to delete it.</AppText> : null}
          <Surface padding="none">
            {listHeld ? <SkeletonPlayerRow tier="card" /> : null}
            {model.shown.map((row, i) => {
              const content = (
                <ListRow
                  avatar={<SimTeamLogo name={row.crest} seat={row.crestSeat} size="card" />}
                  title={row.title}
                  subtitle={row.line}
                  trailing={row.won ? <View style={styles.wonTrailing}><FriendGlyph name="trophy" size={18} color={colors.accent} /><Tag label={homeTagLabel(row.tag)} tone="neutral" /></View> : <Tag label={homeTagLabel(row.tag)} tone="neutral" />}
                  chevron={false}
                  divider={i > 0}
                  onPress={() => go(row.target)}
                  accessibilityLabel={row.game ? `Open game: ${simGameLiteLine(row.game)}` : `Open ${row.title}`}
                  testID="sim-home-row"
                />
              );
              const game = row.game;
              return game ? (
                <ConfirmInPlace
                  key={row.key}
                  variant="icon"
                  mode="sheet"
                  // Delete lives in the row's menu (no red box at the row's edge); its Delete item opens the same confirm pop-up.
                  renderTrigger={(arm) => (
                    <Menu
                      label={`Game options: ${simGameLiteLine(game)}`}
                      testID="sim-game-menu"
                      trigger={<View style={styles.menuTrigger}><Icon name="more" size="md" color={colors.textSecondary} /></View>}
                      items={[{ key: 'delete', icon: 'close', label: 'Delete game', destructive: true, disabled: deletingId !== null, onSelect: arm }]}
                    />
                  )}
                  label={`Delete game: ${simGameLiteLine(game)}`}
                  prompt={simGameDeletePrompt(isPremium, options?.free_season_used)}
                  confirmLabel="Delete"
                  keepLabel="Keep it"
                  errorText="Could not delete it. Try again."
                  disabled={deletingId !== null}
                  onConfirm={() => onDelete(game.id)}
                  rowContent={content}
                />
              ) : (
                <React.Fragment key={row.key}>{content}</React.Fragment>
              );
            })}
          </Surface>
        </>
      )}
    </View>
  );

  return (
    <>
      {turn}
      {tiles}
      {blockNode}
      {list}
      <CompactModule
        id="sim.hub.about"
        title="What is this"
        label="What is Fantasy Sim"
        parts={[{ key: 'line', text: 'Draft a team and play a full season.', strong: true }, { key: 'tags', text: 'Draft, trade, recaps', tone: 'muted' }]}
        defaultOpen={first}
        testID="sim-hub-about"
      >
        <AppText style={styles.body}>
          Draft a full league against AI managers, set your lineup, work waivers and trades week by week, and take on the playoffs. At the end you get a grade. Nothing here touches your real leagues.
        </AppText>
      </CompactModule>
      {renderDaily ? (
        <Sheet open={dailyOpen} onClose={() => setDailyOpen(false)} title="Daily Season" size="sm" testID="sim-daily-sheet">
          {renderDaily(() => setDailyOpen(false))}
        </Sheet>
      ) : null}
      <NewGameSheet
        open={sheetOpen}
        options={options}
        creating={creating}
        onClose={() => setSheetOpen(false)}
        onStart={(body) => {
          setSheetOpen(false);
          closeOverlaysThen(() => onStart(body));
        }}
        onCustomize={(seed) => {
          setSheetOpen(false);
          closeOverlaysThen(() => onCustomize(seed));
        }}
      />
    </>
  );
}

function homeTagLabel(tag: HomeTag): string {
  return tag === 'FRIENDS' ? 'Friends' : tag === 'RANKED' ? 'Ranked' : 'Solo';
}

const HOME_GLYPH: Record<HomeIcon, FriendGlyphName> = { calendar: 'calendar', trophy: 'trophy', people: 'people', flash: 'bolt', ribbon: 'flag' };

/** One tile of Play: a glyph in a round well, the name and one line. The whole tile is the target. */
function PlayTile({ tile, wide, disabled, busy, onPress }: { tile: HomeTile; wide: boolean; disabled: boolean; busy: boolean; onPress: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.tileCell, wide && styles.tileWide, disabled && styles.disabled]}>
      <Surface onPress={disabled ? undefined : onPress} accessibilityLabel={`${tile.title}. ${tile.line}`} style={styles.tile} testID={`sim-tile-${tile.key}`}>
        <View style={styles.tight}>
          <GlyphWell name={HOME_GLYPH[tile.icon]} size={40} tone="accent" />
          <View>
            <AppText style={styles.tileTitle}>{tile.title}</AppText>
            <AppText style={styles.muted}>{busy ? 'Starting...' : tile.line}</AppText>
          </View>
        </View>
      </Surface>
    </View>
  );
}

function NewGameSheet({
  open,
  options,
  creating,
  onClose,
  onStart,
  onCustomize,
}: {
  open: boolean;
  options: SimGameOptionsResponse | null;
  creating: boolean;
  onClose: () => void;
  onStart: (body: SimGameCreateBody) => void;
  onCustomize: (seed: SimSetupState) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const presets = useMemo(() => simHubPresets(options), [options]);
  const [picked, setPicked] = useState<SimPresetId>('quick');
  const preset = presets.find((p) => p.id === picked) ?? presets[0];
  const chips = simHubPresetChips(preset);
  const freeLine = simFreeSeasonLine(options);
  return (
    <Sheet open={open} onClose={onClose} title="New game" size="sm" testID="sim-new-game-sheet">
      <View style={styles.stack}>
        {presets.length > 1 ? (
          <SegmentedTabBar<SimPresetId> options={presets.map((p) => ({ key: p.id, label: p.label, pro: p.pro }))} active={preset.id} onChange={setPicked} showPro />
        ) : null}
        <AppText style={styles.body}>{preset.blurb}</AppText>
        <View style={styles.wrapRow} testID="sim-preset-chips">
          {preset.pro ? <ToneBadge label="Pro" color={colors.premium} size="xs" /> : null}
          {chips.map((chip) => (
            <ToneBadge key={chip} label={chip} color={colors.accent} size="xs" />
          ))}
        </View>
        {freeLine ? <AppText style={styles.muted} testID="sim-free-season-line">{freeLine}</AppText> : null}
        <Button label={creating ? 'Starting...' : preset.action} disabled={creating} onPress={() => onStart(simSetupBody(preset.state))} />
        <Button label="Customize everything" variant="ghost" onPress={() => onCustomize(preset.state)} />
      </View>
    </Sheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { gap: spacing.sm },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    tileCell: { flexGrow: 1, flexBasis: '45%' },
    tileWide: { flexBasis: '100%' },
    tile: { minHeight: 112 },
    tileTitle: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    turnRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
    disabled: { opacity: disabledOpacity },
    stack: { gap: spacing.md },
    tight: { gap: spacing.xs },
    wrapRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    body: { fontSize: FS.body, lineHeight: 21, color: colors.textSecondary },
    muted: { fontSize: FS.label, lineHeight: 18, color: colors.textTertiary },
    grow: { flex: 1, minWidth: 0 },
    menuTrigger: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    wonTrailing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    rowName: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
  });
}
