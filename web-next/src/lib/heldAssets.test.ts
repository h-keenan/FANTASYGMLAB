import { describe, expect, it } from "vitest";

import { dropAssetsNotOnPartner, heldAssetsLine, partnerChangeLine, remapHeldAssets } from "./heldAssets";

const player = (id: string, score: number) => ({ player_id: id, name: `P${id}`, score });
const pick = (id: string, owner: string) => ({ pick_id: id, label: `Pick ${id}`, owner_roster_id: owner });

describe("held assets across a re-read (lens change)", () => {
  it("re-maps held players by id to the new values", () => {
    const next = player("a", 99);
    const r = remapHeldAssets(
      { send: [player("a", 10)], receive: [], sendPicks: [], receivePicks: [] },
      { players: [next], picks: [], myPlayerIds: new Set(["a"]), otherPlayerIds: new Set() },
      (x, y) => (x as typeof next).score === (y as typeof next).score,
    );
    expect(r.held.send[0]).toBe(next);
    expect(r.changed).toBe(true);
  });
  it("keeps a player whose value could not be read and says so", () => {
    const r = remapHeldAssets(
      { send: [], receive: [player("b", 1)], sendPicks: [], receivePicks: [] },
      { players: [], picks: null, myPlayerIds: new Set(), otherPlayerIds: new Set(["b"]) },
    );
    expect(r.held.receive).toHaveLength(1);
    expect(heldAssetsLine(r)).toContain("may be out of date");
  });
});

describe("a side whose roster could not be read", () => {
  it("never calls what is sent or received gone, and says the value may be old", () => {
    const r = remapHeldAssets(
      { send: [player("a", 1)], receive: [player("b", 1)], sendPicks: [], receivePicks: [] },
      { players: [], picks: [], myPlayerIds: new Set(), otherPlayerIds: new Set() },
    );
    expect(r.dropped).toEqual([]);
    expect(r.held.send).toHaveLength(1);
    expect(r.held.receive).toHaveLength(1);
    expect(heldAssetsLine(r)).toContain("Couldn't refresh");
  });
  it("still drops a player a known roster no longer holds", () => {
    const r = remapHeldAssets(
      { send: [player("a", 1)], receive: [], sendPicks: [], receivePicks: [] },
      { players: [player("a", 1)], picks: [], myPlayerIds: new Set(["z"]), otherPlayerIds: new Set() },
    );
    expect(r.dropped).toEqual(["Pa"]);
  });
});

describe("partner change", () => {
  const held = { send: [player("s", 1)], receive: [player("x", 1), player("y", 1)], sendPicks: [], receivePicks: [pick("k1", "2"), pick("k2", "3")] };
  it("takes out receive assets the new partner does not have and keeps what you send", () => {
    const r = dropAssetsNotOnPartner(held, "2", new Set(["x"]));
    expect(r.held.send).toEqual(held.send);
    expect(r.held.receive.map((p) => p.player_id)).toEqual(["x"]);
    expect(r.held.receivePicks.map((k) => k.pick_id)).toEqual(["k1"]);
    expect(r.dropped).toEqual(["Py", "Pick k2"]);
    expect(partnerChangeLine(r.dropped, "Team Two")).toBe("Taken out of this trade because they are not on Team Two's roster: Py, Pick k2.");
  });
  it("Any team keeps everything", () => {
    const r = dropAssetsNotOnPartner(held, "", new Set());
    expect(r.held).toBe(held);
    expect(partnerChangeLine(r.dropped, "")).toBe("");
  });
});
