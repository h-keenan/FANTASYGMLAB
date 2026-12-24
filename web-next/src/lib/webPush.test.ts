import { describe, expect, it } from "vitest";

import { urlBase64ToUint8Array, webPushFlagOn } from "@/lib/webPush";

describe("webPush", () => {
  it("is off unless the flag is exactly on", () => {
    expect(webPushFlagOn(undefined)).toBe(false);
    expect(webPushFlagOn("")).toBe(false);
    expect(webPushFlagOn("1")).toBe(false);
    expect(webPushFlagOn("on")).toBe(true);
    expect(webPushFlagOn(" ON ")).toBe(true);
  });

  it("decodes a url-safe base64 VAPID key", () => {
    // 0xfb 0xff 0xfe encodes to "-__-" in url-safe base64 (and "+//+" in standard).
    expect(Array.from(urlBase64ToUint8Array("-__-"))).toEqual([0xfb, 0xff, 0xfe]);
    expect(Array.from(urlBase64ToUint8Array("YQ"))).toEqual([97]);
  });
});
