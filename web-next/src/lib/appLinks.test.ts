import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GET as appleGet } from "@/app/.well-known/apple-app-site-association/route";
import { GET as androidGet } from "@/app/.well-known/assetlinks.json/route";
import { APP_LINK_PATHS } from "./appLinks";

const app = JSON.parse(readFileSync(join(process.cwd(), "..", "mobile", "app.json"), "utf8")).expo;

describe("links that open the app", () => {
  it("serves Apple's file as JSON for this app and only the paths the app handles", async () => {
    const res = appleGet();
    expect(res.headers.get("content-type")).toContain("application/json");
    const [detail] = (await res.json()).applinks.details;
    expect(detail.appIDs[0].endsWith(`.${app.ios.bundleIdentifier}`)).toBe(true);
    expect(detail.components).toEqual(APP_LINK_PATHS.map((path) => ({ "/": `${path}*` })));
  });

  it("serves Google's file for this app", async () => {
    const [entry] = await androidGet().json();
    expect(entry.target.package_name).toBe(app.android.package);
    expect(entry.target.sha256_cert_fingerprints[0]).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  });

  it("Android claims exactly the same paths", () => {
    const [filter] = app.android.intentFilters;
    expect(filter.autoVerify).toBe(true);
    expect(filter.data).toEqual(APP_LINK_PATHS.map((pathPrefix) => ({ scheme: "https", host: "fantasydesk.app", pathPrefix })));
  });
});
