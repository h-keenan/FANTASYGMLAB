import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { resetAccountCaches } from "./accountCaches";
import { clearFormDraft, useFormDraft } from "./formDraft";

describe("useFormDraft", () => {
  beforeEach(() => resetAccountCaches());

  it("keeps what was typed when the page goes away and comes back", () => {
    const first = renderHook(() => useFormDraft("new-league:name", ""));
    act(() => first.result.current[1]("Sunday"));
    first.unmount();
    expect(renderHook(() => useFormDraft("new-league:name", "")).result.current[0]).toBe("Sunday");
    expect(renderHook(() => useFormDraft("chat:1", "")).result.current[0]).toBe("");
  });

  it("an answer that lands after the page closed still puts the text back (a refused chat message)", () => {
    const page = renderHook(() => useFormDraft("chat:1", ""));
    act(() => page.result.current[1]("hello"));
    act(() => page.result.current[1](""));
    page.unmount();
    page.result.current[1]((now) => (now ? `hello ${now}` : "hello"));
    expect(renderHook(() => useFormDraft("chat:1", "")).result.current[0]).toBe("hello");
  });

  it("is gone once the form is sent, and when the account changes", () => {
    const name = renderHook(() => useFormDraft("new-league:name", ""));
    const chat = renderHook(() => useFormDraft("chat:1", ""));
    act(() => name.result.current[1]("Sunday"));
    act(() => chat.result.current[1]("hi"));
    clearFormDraft("new-league:");
    expect(renderHook(() => useFormDraft("new-league:name", "")).result.current[0]).toBe("");
    expect(renderHook(() => useFormDraft("chat:1", "")).result.current[0]).toBe("hi");
    resetAccountCaches();
    expect(renderHook(() => useFormDraft("chat:1", "")).result.current[0]).toBe("");
  });
});
