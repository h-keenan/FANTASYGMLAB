import { describe, expect, it } from "vitest";

import { normalizeWrappedDeck, wrappedShareModel, wrappedShareText, type WrappedCard } from "./wrapped";
import { wrappedSlides } from "./wrappedDeck";
import { isRecapTrades, isRecapWaiver, radarPoint, radarShape, recapTrio, recapDraftSlide, recapPersonaSlide, recapTradesSlide, recapWaiverSlide } from "./wrappedRecap";
import { ADAMS, draftCard, GIBBS, personaCard, player, realBase, recapDeck, tradesCard, waiverCard } from "./wrappedRecap.fixtures";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;
const body = <K extends string>(s: { body: { kind: string } } | null, kind: K) => {
  expect(s).not.toBeNull();
  expect(s!.body.kind).toBe(kind);
  return s!.body as never as Row;
};

describe("recap slides in the deck", () => {
  it("an old server without the cards leaves the deck exactly as it is", () => {
    const before = wrappedSlides(recapDeck(realBase))!.map((s) => s.key);
    expect(before).toEqual(["intro", "mvp", "luck", "share"]);
    const full = wrappedSlides(recapDeck([...realBase, tradesCard(), waiverCard(), draftCard(), personaCard()]))!.map((s) => s.key);
    expect(full).toEqual(["intro", "mvp", "recap-trades", "recap-waiver", "luck", "recap-draft", "recap-persona", "share"]);
    expect(full.filter((k) => !k.startsWith("recap-"))).toEqual(before);
  });

  it("the recap trades and waiver cards never feed the old Your moves slide", () => {
    const keys = wrappedSlides(recapDeck([...realBase, tradesCard(), waiverCard()]))!.map((s) => s.key);
    expect(keys).not.toContain("moves");
  });

  it("a sim deck's trades, waiver and persona cards keep their own slides", () => {
    const sim: WrappedCard[] = [
      ...realBase,
      { id: "trades", eyebrow: "T", title: "T", sub: null, pro: false, locked: false, data: { best: { grade: "A", week: 3, net: 12, got: [GIBBS], sent: [ADAMS] } } },
      { id: "waiver", eyebrow: "W", title: "W", sub: null, pro: false, locked: false, data: { player: GIBBS, net: 9, week: 4, dropped: null } },
      { id: "persona", eyebrow: "P", title: "P", sub: null, pro: false, locked: false, data: { name: "The Deal Maker", glyph: "swap", lines: [], runner_up: null } },
    ];
    expect(isRecapTrades(sim[3])).toBe(false);
    expect(isRecapWaiver(sim[4])).toBe(false);
    const keys = wrappedSlides(recapDeck(sim))!.map((s) => s.key);
    expect(keys).toContain("moves");
    expect(keys.some((k) => k.startsWith("recap-"))).toBe(false);
  });

  it("locked or data-less cards add nothing and survive normalizeWrappedDeck", () => {
    const deck = normalizeWrappedDeck({ kind: "real", cards: [...realBase, { ...tradesCard(), locked: true }, { ...draftCard(), data: null }] })!;
    expect(wrappedSlides(deck)!.some((s) => s.key.startsWith("recap-"))).toBe(false);
  });

  it("only the manager type card offers a single-card share", () => {
    const slides = wrappedSlides(recapDeck([...realBase, tradesCard(), waiverCard(), draftCard(), personaCard()]))!;
    expect(slides.filter((s) => s.key.startsWith("recap-")).map((s) => [s.key, s.cardId])).toEqual([["recap-trades", null], ["recap-waiver", null], ["recap-draft", null], ["recap-persona", "persona"]]);
    expect(slides.filter((s) => s.key.startsWith("recap-")).every((s) => !!s.tint)).toBe(true);
  });
});

describe("trades", () => {
  it("a win reads as a win with the signed number and names as J. Surname", () => {
    const s = recapTradesSlide(tradesCard(), false)!;
    expect(s.header.title).toBe("You won your best trade");
    const b = body(s, "recapTrades");
    expect(b.hero).toBe("+61.4");
    expect(b.caption).toBe("points gained since week 6");
    expect(b.got.map((a: Row) => a.name)).toEqual(["J. Gibbs"]);
    expect(b.gave.map((a: Row) => a.name)).toEqual(["D. Adams", "2027 round 1 pick"]);
    expect(b.tiles).toEqual([{ value: "4", label: "trades made" }, { value: "3 of 4", label: "gained you points" }]);
  });

  it("a lost trade never says you won, and the number keeps its minus sign", () => {
    const lost = tradesCard({ count: 3, measured: 3, gained: 0 }, { week: 4, net: -22.5, got: [GIBBS], gave: [ADAMS], got_picks: [], gave_picks: [], future_assets: false });
    const s = recapTradesSlide(lost, false)!;
    expect(s.header.title).toBe("Even your best trade cost points");
    expect(s.header.title).not.toMatch(/won/i);
    const b = body(s, "recapTrades");
    expect(b.hero).toBe("-22.5");
    expect(b.heroTone).toBe("neutral");
    expect(b.caption).toBe("points lost since week 4");
  });

  it("one trade: no 'x of y' tile, partial wording", () => {
    const one = tradesCard({ count: 1, measured: 1, gained: 0 }, { week: 4, net: -3, got: [GIBBS], gave: [ADAMS], got_picks: [], gave_picks: [], future_assets: false });
    const s = recapTradesSlide(one, true)!;
    expect(s.header.title).toBe("Your trade has cost points so far");
    expect(body(s, "recapTrades").tiles).toEqual([{ value: "1", label: "trade made" }]);
  });

  it("picks in the trade stay neutral about winning and show as text rows", () => {
    const future = tradesCard({}, { week: 6, net: 30, got: [], gave: [ADAMS], got_picks: [{ season: "2027", round: 1, label: "2027 round 1 pick" }], gave_picks: [], future_assets: true });
    const s = recapTradesSlide(future, false)!;
    expect(s.header.title).toBe("Your best trade added points");
    const b = body(s, "recapTrades");
    expect(b.photo).toBeNull();
    expect(b.got).toEqual([{ player: null, name: "2027 round 1 pick", meta: null }]);
  });

  it("only picks traded: counts the trade, shows no number", () => {
    const s = recapTradesSlide(tradesCard({ count: 2, measured: 0, gained: 0 }, null), false)!;
    expect(s.header.title).toBe("You made 2 trades");
    const b = body(s, "recapTrades");
    expect(b.hero).toBeNull();
    expect(b.got).toEqual([]);
    expect(b.note).toMatch(/only picks/);
  });

  it("a break-even trade is neither a win nor a loss, and a missing week hides the number", () => {
    expect(recapTradesSlide(tradesCard({}, { week: 2, net: 0, got: [GIBBS], gave: [], got_picks: [], gave_picks: [], future_assets: false }), false)!.header.title).toBe("Your best trade broke even on points");
    expect(body(recapTradesSlide(tradesCard({}, { net: 5, got: [GIBBS], gave: [], got_picks: [], gave_picks: [] }), false), "recapTrades").hero).toBeNull();
  });

  it("many players on a side, and a long name, are kept (the screen shortens the list, not the data)", () => {
    const many = Array.from({ length: 5 }, (_, i) => player(String(100 + i), `Christopher Wolfeschlegelsteinhausenberger ${i}`, "WR", "SEA"));
    const b = body(recapTradesSlide(tradesCard({}, { week: 1, net: 4, got: many, gave: [], got_picks: [], gave_picks: [], future_assets: false }), false), "recapTrades");
    expect(b.got).toHaveLength(5);
    expect(b.got[0].name.startsWith("C. ")).toBe(true);
  });

  it("an incomplete history says so and a card without a count is dropped", () => {
    expect(body(recapTradesSlide(tradesCard({ complete: false }), false), "recapTrades").note).toMatch(/could not be loaded/);
    expect(recapTradesSlide({ ...tradesCard(), data: { best: null } }, false)).toBeNull();
  });
});

describe("waiver wire", () => {
  it("prices come from the bid, free agents in a FAAB league say free, and bars scale to the best pickup", () => {
    const s = recapWaiverSlide(waiverCard(), false)!;
    expect(s.header.title).toBe("Your waiver pickups scored 312.6 points");
    const b = body(s, "recapWaiver");
    expect(b.rows.map((r: Row) => r.meta)).toEqual(["Week 3 · $14 bid", "Week 5 · free", "Week 9 · $22 bid"]);
    expect(b.rows[0].fraction).toBe(1);
    expect(b.rows[2].fraction).toBeCloseTo(79.5 / 128.2, 3);
    expect(b.tiles).toEqual([{ value: "2nd", label: "most waiver points in your league" }, { value: "$36", label: "of $100 spent on waivers" }]);
    expect(b.gotAway).toBe("The one that got away: you dropped B. Thomas in week 2. He scored 141.0 for someone else.");
  });

  it("no FAAB: no bid, no budget tile, no 'free' label; no got-away: that row is hidden", () => {
    const s = recapWaiverSlide(waiverCard({ faab: undefined, got_away: null, pickups: [{ player: GIBBS, week: 3, pts: 50, net: 50, starts: 4, dropped: null }], pickup_count: 1, total_pts: 50, rank: 1 }), true)!;
    expect(s.header.title).toBe("Your waiver pickup has scored 50.0 points");
    const b = body(s, "recapWaiver");
    expect(b.rows[0].meta).toBe("Week 3");
    expect(b.tiles).toEqual([{ value: "1st", label: "most waiver points in your league" }]);
    expect(b.gotAway).toBeNull();
  });

  it("a single-team league hides the rank, a zero spend hides the money, nothing usable drops the card", () => {
    expect(body(recapWaiverSlide(waiverCard({ teams: 1, rank: 1, faab: { spent: 0, budget: 100 } }), false), "recapWaiver").tiles).toEqual([]);
    expect(recapWaiverSlide(waiverCard({ pickups: [] }), false)).toBeNull();
    expect(recapWaiverSlide(waiverCard({ total_pts: undefined }), false)).toBeNull();
  });

  it("negative points are shown as they are, never as a win", () => {
    const s = recapWaiverSlide(waiverCard({ total_pts: -3.2, pickups: [{ player: GIBBS, week: 3, pts: -3.2, net: -3.2, starts: 1, dropped: null }], pickup_count: 1 }), false)!;
    expect(s.header.title).toBe("Your waiver pickup did not add points");
    expect(body(s, "recapWaiver").rows[0].fraction).toBeNull();
  });

  it("a defense or a player with no headshot keeps an entry (the avatar fallback draws it)", () => {
    const dst = player("SEA", "Seattle Seahawks", "DEF", "SEA");
    const b = body(recapWaiverSlide(waiverCard({ pickups: [{ player: dst, week: 2, pts: 90, net: 90, starts: 5, dropped: null }], pickup_count: 1, total_pts: 90 }), false), "recapWaiver");
    expect(b.photos[0].headshot_id).toBeNull();
    expect(b.rows[0].player.pos).toBe("DEF");
  });
});

describe("draft class", () => {
  it("leads with the best pick's slot and says what the data says", () => {
    const s = recapDraftSlide(draftCard())!;
    expect(s.header.title).toBe("Your round 6 pick beat its slot");
    const b = body(s, "recapDraft");
    expect(b.hero).toBe("Pick 6.04");
    expect(b.caption).toBe("J. Daniels finished 2nd at QB");
    expect(b.grade).toBe("A");
    expect(b.rows.map((r: Row) => [r.meta, r.grade])).toEqual([["Pick 1.04 · finished 1st at WR", "A"], ["Pick 2.07 · finished 4th at WR", "A"], ["Pick 3.04 · finished 19th at WR", "C"]]);
    expect(b.foot).toBe("9 of 14 picks graded");
  });

  it("a best pick that did not beat its slot is never called a win", () => {
    const weak = draftCard({ best: { player: GIBBS, position: "RB", taken_rank: 3, finish: 9, pts: 80, grade: "F", score: -0.75, overall: 25, round: 3, pick: 1, label: "3.01" }, others: [] });
    const s = recapDraftSlide(weak)!;
    expect(s.header.title).toBe("Your best pick has not paid off yet");
    expect(body(s, "recapDraft").rows).toEqual([]);
  });

  it("auction price, keepers note and missing optional fields", () => {
    const auction = draftCard({ type: "auction", kept: 2, best: { player: GIBBS, position: "RB", taken_rank: 5, finish: 1, pts: 200, grade: "A", score: 0.5, cost: 34, overall: null, round: null, pick: null, label: null }, others: [{ player: ADAMS, position: "WR", taken_rank: 1, finish: 2, pts: 150, grade: null, score: 0.1, cost: 55 }] });
    const s = recapDraftSlide(auction)!;
    expect(s.header.title).toBe("Your best bid beat its price");
    const b = body(s, "recapDraft");
    expect(b.hero).toBe("$34");
    expect(b.rows[0].grade).toBeNull();
    expect(b.rows[0].meta).toBe("$55 · finished 2nd at WR");
    expect(b.foot).toMatch(/Keepers are not graded/);
  });

  it("no best pick, or a card with the wrong id, is dropped", () => {
    expect(recapDraftSlide(draftCard({ best: {} }))).toBeNull();
    expect(recapDraftSlide({ ...draftCard(), id: "steal" })).toBeNull();
  });
});

describe("manager type", () => {
  it("four axes in a fixed order, keeps labelled Loyalty, no Risk or Patience", () => {
    const s = recapPersonaSlide(personaCard())!;
    expect(s.header.title).toBe("The Deal Maker");
    const b = body(s, "recapPersona");
    expect(b.axes.map((a: Row) => a.label)).toEqual(["Trades", "Waivers", "Lineups", "Loyalty"]);
    expect(JSON.stringify(b)).not.toMatch(/Risk|Patience/);
    expect(b.facts).toEqual([
      { title: "4 trades", sub: "league average 1.6" },
      { title: "91% of your best lineup", sub: "league average 84%" },
      { title: "Kept 5 of 14 drafted players", sub: "league average 60%" },
    ]);
    expect(b.runnerUp).toBe("Runner-up: The Waiver Hawk");
  });

  it("a missing axis is left out, never drawn as zero", () => {
    const b = body(recapPersonaSlide(personaCard({ axes: { trades: 0.9, waivers: null, lineups: 0.4, keeps: null }, axes_missing: ["waivers", "keeps"] })), "recapPersona");
    expect(b.axes.map((a: Row) => a.key)).toEqual(["trades", "lineups"]);
  });

  it("no facts and no runner-up hide those rows; an unnamed type is dropped; sim personas are ignored", () => {
    const b = body(recapPersonaSlide(personaCard({ facts: [], runner_up: null, complete: false })), "recapPersona");
    expect(b.facts).toEqual([]);
    expect(b.runnerUp).toBeNull();
    expect(b.note).toMatch(/could not be loaded/);
    expect(recapPersonaSlide(personaCard({ name: "" }))).toBeNull();
    expect(recapPersonaSlide(personaCard({ axes: undefined, key: undefined }))).toBeNull();
  });

  it("a team that took over mid-season with no trades and no keeps still gets a type from what it has", () => {
    const b = body(recapPersonaSlide(personaCard({ name: "The Steady Hand", axes: { trades: 0, waivers: 0.2, lineups: 0.7, keeps: null }, facts: [{ axis: "trades", mine: 0, league_avg: 1.6, text: "0 trades, the league average was 1.6" }] })), "recapPersona");
    expect(b.facts[0]).toEqual({ title: "0 trades", sub: "league average 1.6" });
    expect(b.axes).toHaveLength(3);
  });
});

describe("sharing the manager type", () => {
  it("the single-card share model carries the type, its facts and the runner-up, without em-dashes", () => {
    const model = wrappedShareModel(personaCard(), { season_label: "2026 season", team_name: "Gridiron Ghosts" });
    expect(model.headline).toBe("The Deal Maker");
    expect(model.rows.map((r) => r.value)).toContain("4 trades, the league average was 1.6");
    expect(model.chip).toBe("Runner-up: The Waiver Hawk");
    expect(wrappedShareText(model)).not.toMatch(/\u2014/);
  });
});

describe("copy and geometry", () => {
  it("no em-dash and no emoji in any headline or line", () => {
    const slides = wrappedSlides(recapDeck([...realBase, tradesCard(), waiverCard(), draftCard(), personaCard()]))!;
    const text = JSON.stringify(slides.filter((s) => s.key.startsWith("recap-")));
    expect(text).not.toMatch(/—|–/);
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("radar points start straight up and the shape keeps a floor", () => {
    const top = radarPoint(100, 100, 50, 0, 4);
    expect(top.x).toBeCloseTo(100);
    expect(top.y).toBeCloseTo(50);
    const shape = radarShape(100, 100, 50, [0, 1, 0, 1]);
    expect(shape[0].y).toBeLessThan(100);
    expect(shape[1].x).toBeCloseTo(150);
  });
});

describe("waiver photo order", () => {
  const names = (n: number) => {
    const all = (waiverCard().data as { pickups: unknown[] }).pickups;
    const b = body(recapWaiverSlide(waiverCard({ pickups: all.slice(0, n) }), false), "recapWaiver");
    return recapTrio(b.photos).map((t) => [t.player.name, t.big]);
  };
  it("the top pickup is the big middle photo: 2nd, 1st, 3rd", () => {
    expect(names(3)).toEqual([["Ladd McConkey", false], ["Bucky Irving", true], ["Brock Bowers", false]]);
  });
  it("two pickups put the top one big on the right, one pickup is just the top", () => {
    expect(names(2)).toEqual([["Ladd McConkey", false], ["Bucky Irving", true]]);
    expect(names(1)).toEqual([["Bucky Irving", true]]);
  });
});
