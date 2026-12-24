import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const getConfig = vi.fn();
vi.mock("@/lib/api", () => ({
  api: { getWebPushConfig: () => getConfig(), registerWebPush: vi.fn(), unregisterWebPush: vi.fn() },
}));

import { WebPushToggle } from "@/components/WebPushToggle";

afterEach(() => {
  vi.unstubAllEnvs();
  getConfig.mockReset();
});

describe("WebPushToggle", () => {
  it("renders nothing and never calls the server while the flag is off", async () => {
    const { container } = render(<WebPushToggle />);
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
    expect(getConfig).not.toHaveBeenCalled();
  });

  it("renders nothing when the browser lacks Web Push support", async () => {
    vi.stubEnv("NEXT_PUBLIC_WEB_PUSH", "on");
    const { container } = render(<WebPushToggle />);
    await Promise.resolve();
    expect(screen.queryByText("Browser notifications")).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });
});
