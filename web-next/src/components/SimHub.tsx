"use client";

import { useMemo, useState, type ReactNode } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { FriendGlyph, GlyphWell } from "@/components/friends/FriendGlyph";
import { NavProMarker } from "@/components/NavProMarker";
import { PillRow } from "@/components/PillRow";
import { SectionHeading } from "@/components/SectionHeading";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { ToneBadge } from "@/components/ToneBadge";
import { CompactModule } from "@/components/ui/CompactModule";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { Icon } from "@/components/ui/Icon";
import { SkeletonPlayerRow, SkeletonTile } from "@/components/Skeleton";
import { ListRow, Surface } from "@/components/ui/kit";
import { Menu } from "@/components/ui/Menu";
import { Sheet } from "@/components/ui/Sheet";
import { Tag } from "@/components/ui/Tag";
import type { FriendGlyphName } from "@/lib/friendGlyphs";
import { GAUNTLET_PATH } from "@/lib/simGauntlet";
import { simCanManageGames, simFreeSeasonLine, simGameDeletePrompt, simGameLiteLine, simSetupBody, type SimGameCreateBody, type SimGameLite, type SimGameOptionsResponse, type SimSetupState } from "@/lib/simGame";
import { HOME_LIST_TITLE, HOME_PLAY_TITLE, HOME_SEE_ALL, HOME_SEE_LESS, HOME_TURN_TITLE, simHomeModel, type HomeIcon, type HomeSources, type HomeTag, type HomeTarget, type HomeTile, type HomeTileKey } from "@/lib/simHomePage";
import { simHubEmptyHint, simHubMode, simHubPresetChips, simHubPresets, type SimPresetId } from "@/lib/simHubPresets";
import { LargeTitle } from "@/components/ui/TitleKit";

/**
 * The Fantasy Sim home (the approved picture "Sim home"): three parts. "Your turn" appears only when something waits for you; "Play" is the
 * tiles (Daily Season, Ranked, Friends leagues, Solo game, and the Gauntlet while its season is open, each only when the server has it on);
 * "Your leagues and games" is one list with a tag (Friends, Ranked, Solo) and See all past a handful. With every switch off the page is the
 * Solo tile and the saved games, so nothing anybody can reach today is lost (saved games, delete, the explainer). What is on, and what
 * waits, comes from lib/simHomePage.ts (the same file the app uses). Real NFL leagues are never part of this page. Mobile twin:
 * mobile/src/components/SimHub.tsx.
 */
export function SimHub({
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
  onNavigate: (path: string) => void;
  onManage: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<boolean>;
  onStart: (body: SimGameCreateBody) => void;
  onCustomize: (seed: SimSetupState) => void;
  /** "I'm here" on a missed-week item: sends the league's check_in (the page says how it went and clears the item). */
  onCheckIn?: (leagueId: string, week: number) => Promise<void>;
}) {
  const [checkingIn, setCheckingIn] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const mode = simHubMode(games.length);
  const presetNames = useMemo(() => simHubPresets(options), [options]);
  const first = mode === "first";
  const model = useMemo(() => simHomeModel(games, home, expanded), [games, home, expanded]);

  const go = (target: HomeTarget) => {
    if (target.type === "here") {
      if (!onCheckIn) onNavigate(`/sim-leagues/${encodeURIComponent(target.id)}`);
      else if (checkingIn === null) {
        setCheckingIn(target.id);
        void onCheckIn(target.id, target.week).finally(() => setCheckingIn(null));
      }
    } else if (target.type === "game") onOpen(target.id);
    else if (target.type === "league") onNavigate(`/sim-leagues/${encodeURIComponent(target.id)}`);
    else if (target.type === "trades") onNavigate(`/sim-leagues/${encodeURIComponent(target.id)}/trades`);
    else if (target.type === "lineup") onNavigate(`/sim-leagues/${encodeURIComponent(target.id)}/lineup`);
    else onNavigate(`/sim-lobby/${encodeURIComponent(target.code)}`);
  };
  const press = (key: HomeTileKey) => {
    if (key === "daily") setDailyOpen(true);
    else if (key === "ranked") onNavigate("/sim-leagues");
    else if (key === "friends") onNavigate("/sim-lobby");
    else if (key === "gauntlet") onNavigate(GAUNTLET_PATH);
    else setSheetOpen(true);
  };

  const turn = model.turn.length ? (
    <section className="flex flex-col gap-2" aria-label={HOME_TURN_TITLE} data-testid="sim-turn">
      <SectionHeading>{HOME_TURN_TITLE}</SectionHeading>
      <Surface variant="primary" padding="none">
        {model.turn.map((item) => (
          <div key={item.key} className="flex min-h-14 items-center gap-3 px-3 py-2">
            <SimTeamLogo name={item.crest.name} seat={item.crest.seat} size="row" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-bold">{item.title}</span>
              <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{item.line}</span>
            </span>
            <Button size="sm" loading={item.target.type === "here" && checkingIn === item.target.id} onClick={() => go(item.target)} aria-label={`${item.button}: ${item.title}`}>{item.button}</Button>
          </div>
        ))}
      </Surface>
    </section>
  ) : null;

  // A switch that has not answered keeps its tile's place (after the page's short wait), so the tiles after it do not jump when it lands.
  const held = (key: HomeTileKey): boolean =>
    key === "daily" ? home.daily.status === "pending" : key === "ranked" ? home.ranked.status === "pending" : key === "friends" ? home.lobbies.status === "pending" : key === "gauntlet" ? home.gauntlet.status === "pending" : false;
  const tileKeys: HomeTileKey[] = ["daily", "ranked", "friends", "solo", "gauntlet"];
  const placed = tileKeys.flatMap((key): { key: HomeTileKey; tile: HomeTile | null }[] => {
    if (held(key)) return [{ key, tile: null }];
    const tile = model.tiles.find((t) => t.key === key);
    return tile ? [{ key, tile }] : [];
  });
  const tiles = (
    <section className="flex flex-col gap-2" aria-label={HOME_PLAY_TITLE} data-testid="sim-play">
      <SectionHeading>{HOME_PLAY_TITLE}</SectionHeading>
      <div className={`grid gap-3 ${placed.length === 1 ? "grid-cols-1" : "grid-cols-2 [&>*:last-child:nth-child(odd)]:col-span-2"}`}>
        {placed.map(({ key, tile }) =>
          tile ? <PlayTile key={key} tile={tile} disabled={key === "solo" && (Boolean(block) || creating)} busy={key === "solo" && creating} onPress={() => press(key)} /> : <SkeletonTile key={key} />,
        )}
      </div>
    </section>
  );
  const listHeld = home.leagues.status === "pending" || home.myLobbies.status === "pending";

  const blockNode = block ? (
    <div className="flex flex-col gap-2">
      <p className="text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="new-game-block">{block}</p>
      <div className="flex flex-wrap items-center gap-2">
        {isPremium === false ? <ButtonLink href="/premium" variant="primary" size="sm">Go Pro</ButtonLink> : null}
        {simCanManageGames(isPremium) ? <Button variant="secondary" size="sm" onClick={onManage}>Manage games / delete one</Button> : null}
      </div>
    </div>
  ) : null;

  const list = (
    <section id="sim-saved-games" className="flex flex-col gap-2" aria-label={HOME_LIST_TITLE} data-testid="sim-list">
      <SectionHeading
        action={model.hasMore ? <button type="button" className="min-h-11 px-1 text-sm font-bold" style={{ color: "var(--color-accent)" }} onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>{expanded ? HOME_SEE_LESS : HOME_SEE_ALL}</button> : undefined}
      >
        {HOME_LIST_TITLE}
      </SectionHeading>
      {model.rows.length === 0 && listHeld ? (
        <Surface padding="none"><SkeletonPlayerRow tier="card" /></Surface>
      ) : model.rows.length === 0 ? (
        <EmptyState title="No games yet" subtitle={simHubEmptyHint(presetNames)} />
      ) : (
        <>
          {managing ? <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>Open the menu on a game to delete it.</p> : null}
          <Surface padding="none">
            {listHeld ? <SkeletonPlayerRow tier="card" /> : null}
            {model.shown.map((row, i) => (
              <div key={row.key} className="relative flex items-stretch" style={i > 0 ? { borderTop: "var(--border-width-default) solid var(--color-border)" } : undefined}>
                <div className="min-w-0 flex-1">
                  <ListRow
                    avatar={<SimTeamLogo name={row.crest} seat={row.crestSeat} size="card" />}
                    title={row.title}
                    subtitle={row.line}
                    trailing={row.won ? <span className="inline-flex items-center gap-2"><span style={{ color: "var(--color-accent)" }}><FriendGlyph name="trophy" size={18} /></span><Tag label={homeTagLabel(row.tag)} tone="neutral" /></span> : <Tag label={homeTagLabel(row.tag)} tone="neutral" />}
                    chevron={false}
                    divider={false}
                    onPress={() => go(row.target)}
                    ariaLabel={row.game ? `Open game: ${simGameLiteLine(row.game)}` : `Open ${row.title}`}
                    testId="sim-home-row"
                  />
                </div>
                {row.game ? (
                  <ConfirmInPlace
                    variant="icon"
                    mode="sheet"
                    overlay="parent"
                    // Delete lives in the row's menu (no red box glued to the row's edge); its Delete item opens the same confirm step in place.
                    renderTrigger={(arm) => (
                      <Menu
                        label={`Game options: ${simGameLiteLine(row.game!)}`}
                        testId="sim-game-menu"
                        trigger={<Icon name="more" size="md" />}
                        items={[{ key: "delete", icon: "close", label: "Delete game", destructive: true, disabled: deletingId !== null, onSelect: arm }]}
                      />
                    )}
                    label={`Delete game: ${simGameLiteLine(row.game)}`}
                    prompt={simGameDeletePrompt(isPremium, options?.free_season_used)}
                    confirmLabel="Delete"
                    keepLabel="Keep it"
                    errorText="Could not delete it. Try again."
                    disabled={deletingId !== null}
                    onConfirm={() => onDelete(row.game!.id)}
                  />
                ) : null}
              </div>
            ))}
          </Surface>
        </>
      )}
    </section>
  );

  const about = (
    <CompactModule
      id="sim.hub.about"
      title="What is this"
      label="What is Fantasy Sim"
      parts={[{ key: "line", text: "Draft a team and play a full season.", strong: true }, { key: "tags", text: "Draft, trade, recaps", tone: "muted" }]}
      defaultOpen={first}
      testId="sim-hub-about"
    >
      <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
        Draft a full league against AI managers, set your lineup, work waivers and trades week by week, and take on the playoffs. At the end you get a grade. Nothing here touches your real leagues.
      </p>
    </CompactModule>
  );

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <LargeTitle>Fantasy Sim</LargeTitle>
      </div>
      <DeskColumns
        sideSize="wide"
        testId="sim-hub-home"
        main={
          <>
            {turn}
            {tiles}
            {blockNode}
          </>
        }
        side={
          <>
            {list}
            {about}
          </>
        }
      />
      {renderDaily ? (
        <Sheet open={dailyOpen} onClose={() => setDailyOpen(false)} title="Daily Season" size="sm" testId="sim-daily-sheet">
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
          onStart(body);
        }}
        onCustomize={(seed) => {
          setSheetOpen(false);
          onCustomize(seed);
        }}
      />
    </>
  );
}

function homeTagLabel(tag: HomeTag): string {
  return tag === "FRIENDS" ? "Friends" : tag === "RANKED" ? "Ranked" : "Solo";
}

/** One tile of Play: a glyph in a round well, the name and one line. A button; the whole tile is the target. */
function PlayTile({ tile, disabled, busy, onPress }: { tile: HomeTile; disabled: boolean; busy: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      className="glass-surface kit-surface-tap flex min-h-28 flex-col items-start gap-2 p-3 text-left"
      style={{ opacity: disabled ? "var(--opacity-disabled)" : 1, cursor: disabled ? "not-allowed" : "pointer" }}
      disabled={disabled}
      aria-busy={busy || undefined}
      onClick={onPress}
      data-testid={`sim-tile-${tile.key}`}
    >
      <GlyphWell name={HOME_GLYPH[tile.icon]} size={40} tone="accent" />
      <span className="flex flex-col">
        <span className="text-base font-extrabold">{tile.title}</span>
        <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>{busy ? "Starting..." : tile.line}</span>
      </span>
    </button>
  );
}

const HOME_GLYPH: Record<HomeIcon, FriendGlyphName> = { calendar: "calendar", trophy: "trophy", people: "people", flash: "bolt", ribbon: "flag" };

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
  const presets = useMemo(() => simHubPresets(options), [options]);
  const [picked, setPicked] = useState<SimPresetId>("quick");
  const preset = presets.find((p) => p.id === picked) ?? presets[0];
  const chips = simHubPresetChips(preset);
  const freeLine = simFreeSeasonLine(options);
  return (
    <Sheet open={open} onClose={onClose} title="New game" size="sm" testId="sim-new-game-sheet">
      <div className="flex flex-col gap-3">
        {presets.length > 1 ? (
          <PillRow
            ariaLabel="Game preset"
            variant="fill"
            options={presets.map((p) => ({ label: p.label, value: p.id, icon: p.pro ? <NavProMarker /> : undefined }))}
            active={preset.id}
            onSelect={(value) => setPicked(value as SimPresetId)}
          />
        ) : null}
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{preset.blurb}</p>
        <div className="flex flex-wrap items-center gap-1.5" data-testid="sim-preset-chips">
          {preset.pro ? <NavProMarker /> : null}
          {chips.map((chip) => (
            <ToneBadge key={chip} label={chip} color="var(--color-accent)" size="xs" />
          ))}
        </div>
        {freeLine ? <p className="text-xs" data-testid="sim-free-season-line" style={{ color: "var(--color-text-muted)" }}>{freeLine}</p> : null}
        <Button fullWidth disabled={creating} onClick={() => onStart(simSetupBody(preset.state))}>
          {creating ? "Starting..." : preset.action}
        </Button>
        <Button variant="ghost" fullWidth onClick={() => onCustomize(preset.state)}>
          Customize everything
        </Button>
      </div>
    </Sheet>
  );
}
