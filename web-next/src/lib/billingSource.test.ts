import { describe, expect, it } from "vitest";
import { BILLING_COPY, billingSourceOf, manageBilling } from "./billingSource";

describe("billingSource routing", () => {
  it("normalizes unexpected values to unknown", () => {
    expect(billingSourceOf("stripe")).toBe("stripe");
    expect(billingSourceOf("STORE")).toBe("store");
    expect(billingSourceOf("none")).toBe("unknown");
    expect(billingSourceOf(undefined)).toBe("unknown");
  });
  it("web: stripe opens the portal, store explains the store, unknown keeps the portal with a note", () => {
    expect(manageBilling("stripe", "web")).toMatchObject({ action: "stripe_portal", note: "" });
    expect(manageBilling("store", "web")).toMatchObject({ action: "store_settings", note: BILLING_COPY.storeNoteWeb });
    expect(manageBilling(undefined, "web")).toMatchObject({ action: "stripe_portal", note: BILLING_COPY.unknownNoteWeb });
  });
  it("app: stripe goes to the web account, store keeps the store, unknown keeps the store with a note", () => {
    expect(manageBilling("stripe", "app")).toMatchObject({ action: "web_account", label: BILLING_COPY.manageOnWeb });
    expect(manageBilling("store", "app")).toMatchObject({ action: "store_settings", note: "" });
    expect(manageBilling("weird", "app")).toMatchObject({ action: "store_settings", note: BILLING_COPY.unknownNoteApp });
  });
  it("iPhone: a web subscriber gets plain text only, never a link out", () => {
    expect(manageBilling("stripe", "ios")).toMatchObject({ action: "text_only", note: BILLING_COPY.webNoteIos });
    expect(manageBilling("store", "ios").action).toBe("store_settings");
  });
  it("has no em-dash in any copy", () => {
    for (const v of Object.values(BILLING_COPY)) expect(v).not.toContain("—");
  });
});
