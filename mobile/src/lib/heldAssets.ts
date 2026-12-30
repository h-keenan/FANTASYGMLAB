// What a trade builder holds after its rosters and values are read again (pure, no React; the node tests share it).
//
// A trade in progress holds player and pick OBJECTS taken from one read. When the rosters are read again (a lens change, a
// refresh) those objects carry the old read's values, so they are re-mapped by id to the new ones. A held player who is no
// longer where the trade needs him (traded away elsewhere, dropped) or a pick that is gone is dropped, and said so in plain words.
// Only an answer can take something out: when a value could not be read (the picks read or a player lookup failed) the asset stays,
// and the line says its value may be old, so a bad connection never empties a trade or blames the rosters.

export interface HeldPlayer {
  player_id: string;
  name?: string | null;
}
export interface HeldPick {
  pick_id: string;
  label?: string | null;
}

export interface HeldAssets<P extends HeldPlayer, K extends HeldPick> {
  send: P[];
  receive: P[];
  sendPicks: K[];
  receivePicks: K[];
}

export interface FreshRead<P extends HeldPlayer, K extends HeldPick> {
  /** Every player the new read ranked (including ones fetched by id). */
  players: readonly P[];
  /** Null when the picks could not be read this time. */
  picks: readonly K[] | null;
  /** Player ids on the user's roster now. An empty set means that roster could not be read, so nothing sent is called gone. */
  myPlayerIds: ReadonlySet<string>;
  /** Player ids on every other roster now. An empty set means those rosters could not be read, so nothing received is called gone. */
  otherPlayerIds: ReadonlySet<string>;
  /** Roster id owning each pick now, to test a send pick is still ours (optional: skipped when absent). */
  myRosterId?: string;
}

export interface RemapResult<P extends HeldPlayer, K extends HeldPick> {
  held: HeldAssets<P, K>;
  /** Display names of everything that was dropped. */
  dropped: string[];
  /** Display names of everything kept without a new value, because that part of the read failed. */
  unread: string[];
  /** True when any held player or pick was replaced by its new value or dropped. */
  changed: boolean;
  /** True when a held asset kept its place but its value moved in the new read (the old verdict no longer matches). */
  repriced: boolean;
}

export function remapHeldAssets<P extends HeldPlayer, K extends HeldPick & { owner_roster_id?: string }>(
  held: HeldAssets<P, K>,
  fresh: FreshRead<P, K>,
  /** Whether a re-read asset still carries the value the verdict was graded on (default: the very same object). A refresh that
   * changes nothing must not retire a verdict. */
  sameValue: (a: P | K, b: P | K) => boolean = (a, b) => a === b,
): RemapResult<P, K> {
  const playerById = new Map(fresh.players.map((p) => [p.player_id, p]));
  const pickById = new Map((fresh.picks ?? []).map((k) => [k.pick_id, k]));
  const dropped: string[] = [];
  const unread: string[] = [];
  let changed = false;
  let repriced = false;

  const mapPlayers = (list: P[], sideKnown: boolean, stillValid: (id: string) => boolean): P[] => {
    const out: P[] = [];
    for (const old of list) {
      const next = playerById.get(old.player_id);
      // A side whose roster did not load has no answer about who holds whom: never "gone", only kept (and re-priced if the read has it).
      if (sideKnown && !stillValid(old.player_id)) {
        dropped.push(old.name || 'A player');
        changed = true;
        continue;
      }
      if (!next) {
        unread.push(old.name || 'A player');
        out.push(old);
        continue;
      }
      if (!sameValue(old, next)) { changed = true; repriced = true; }
      out.push(next);
    }
    return out;
  };
  const mapPicks = (list: K[], isMine: boolean): K[] => {
    if (fresh.picks === null) {
      for (const old of list) unread.push(old.label || 'A pick');
      return list;
    }
    const out: K[] = [];
    for (const old of list) {
      const next = pickById.get(old.pick_id);
      const lostSide = next && fresh.myRosterId && isMine !== (next.owner_roster_id === fresh.myRosterId);
      if (!next || lostSide) {
        dropped.push(old.label || 'A pick');
        changed = true;
        continue;
      }
      if (!sameValue(old, next)) { changed = true; repriced = true; }
      out.push(next);
    }
    return out;
  };

  const result: HeldAssets<P, K> = {
    send: mapPlayers(held.send, fresh.myPlayerIds.size > 0, (id) => fresh.myPlayerIds.has(id)),
    receive: mapPlayers(held.receive, fresh.otherPlayerIds.size > 0, (id) => fresh.otherPlayerIds.has(id)),
    sendPicks: mapPicks(held.sendPicks, true),
    receivePicks: mapPicks(held.receivePicks, false),
  };
  return { held: result, dropped, unread, changed, repriced };
}

const nameList = (names: readonly string[]) => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`);

/** What a re-read did to the trade in progress, in plain words, or '' when there is nothing to say. */
export function heldAssetsLine({ dropped, unread, repriced = false }: { dropped: readonly string[]; unread: readonly string[]; repriced?: boolean }): string {
  const lines: string[] = [];
  if (dropped.length > 0) lines.push(`Taken out of this trade because the rosters changed: ${nameList(dropped)}.`);
  if (unread.length > 0) lines.push(`Couldn't refresh the value of: ${nameList(unread)}. It may be out of date.`);
  if (repriced) lines.push('Values moved with the latest read, so the earlier grade was cleared. Grade the trade again.');
  return lines.join(' ');
}

export interface PartnerChange<P extends HeldPlayer, K extends HeldPick & { owner_roster_id?: string }> {
  held: HeldAssets<P, K>;
  /** Display names of what the new partner cannot give. */
  dropped: string[];
}

/**
 * The partner changed: what you receive must come from the new partner, so a player not on that roster and a pick that team does not own
 * are taken out (what you send is yours either way). "Any team" (`partnerRosterId` empty) keeps everything.
 */
export function dropAssetsNotOnPartner<P extends HeldPlayer, K extends HeldPick & { owner_roster_id?: string }>(
  held: HeldAssets<P, K>,
  partnerRosterId: string,
  partnerPlayerIds: ReadonlySet<string>,
): PartnerChange<P, K> {
  if (!partnerRosterId) return { held, dropped: [] };
  const dropped: string[] = [];
  const receive = held.receive.filter((p) => {
    if (partnerPlayerIds.has(p.player_id)) return true;
    dropped.push(p.name || 'A player');
    return false;
  });
  const receivePicks = held.receivePicks.filter((k) => {
    if (k.owner_roster_id === partnerRosterId) return true;
    dropped.push(k.label || 'A pick');
    return false;
  });
  if (dropped.length === 0) return { held, dropped };
  return { held: { ...held, receive, receivePicks }, dropped };
}

/** Said when a partner change took assets out of the trade, or '' when nothing was taken out. */
export function partnerChangeLine(dropped: readonly string[], partnerName: string): string {
  if (dropped.length === 0) return '';
  return `Taken out of this trade because they are not on ${partnerName || 'that team'}'s roster: ${nameList(dropped)}.`;
}
