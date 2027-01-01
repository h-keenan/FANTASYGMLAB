import { describe, expect, it } from "vitest";

import { simDeviceTimeZone } from "./deviceTimeZone";

describe("simDeviceTimeZone", () => {
  it("sends the device IANA zone with a friends league start", () => {
    expect(simDeviceTimeZone()).toEqual({ time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  });
});
