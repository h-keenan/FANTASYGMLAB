import { describe, expect, it } from "vitest";

import { waiversHeaderParts, waiversHeaderValue } from "./waiversHeader";

describe("waiversHeaderParts", () => {
  it("summarizes available, FAAB and team need in one line", () => {
    const parts = waiversHeaderParts({ available: 394, faabLabel: "FAAB", faab: "$81", need: "QB" });
    expect(parts.map((p) => p.text)).toEqual(["394 available", "$81 FAAB", "Need QB"]);
    expect(parts.find((p) => p.key === "need")?.tone).toBe("warning");
    expect(waiversHeaderValue("QB")).toEqual({ text: "Need QB", tone: "warning" });
  });
  it("drops what is unknown and says covered plainly", () => {
    expect(waiversHeaderParts({ available: null, faabLabel: "FAAB", faab: "—", need: "—" })).toEqual([]);
    expect(waiversHeaderParts({ available: 3, faabLabel: "Waivers", faab: "Rolling", need: "Covered" }).map((p) => p.text)).toEqual(["3 available", "Rolling Waivers", "Covered"]);
    expect(waiversHeaderValue("Covered")).toEqual({ text: "Covered", tone: "success" });
    expect(waiversHeaderValue("—")).toBeNull();
  });
});

describe("waiversHeaderParts roster room", () => {
  it("adds the roster-room part when given and omits it when null", () => {
    const room = { label: "Roster full", tone: "warning" as const };
    expect(waiversHeaderParts({ available: 10, faabLabel: "FAAB", faab: "$81", need: "QB", room }).map((p) => p.text)).toEqual(["10 available", "$81 FAAB", "Need QB", "Roster full"]);
    expect(waiversHeaderParts({ available: 10, faabLabel: "FAAB", faab: "$81", need: "QB", room: null }).map((p) => p.text)).toEqual(["10 available", "$81 FAAB", "Need QB"]);
  });
});
