import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PremiumContent } from "./PremiumContent";
import { ApiError, api, type BillingPlan } from "@/lib/api";

const authState = vi.hoisted(() => ({ isGuest: false }));
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    isGuest: authState.isGuest,
    session: null,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signInWithOAuth: vi.fn(),
  }),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      startBillingCheckout: vi.fn(),
      openBillingPortal: vi.fn(),
    },
  };
});

const PRO_FEATURES = ["Full League Pulse", "Full waiver board"];
const FRONT_OFFICE_FEATURES = ["Everything in Pro", "Priority support"];

const PLANS: BillingPlan[] = [
  { tier: "pro", interval: "monthly", label: "Monthly", price: "$9.99", cadence: "per month", features: PRO_FEATURES },
  { tier: "pro", interval: "annual", label: "Annual", price: "$59.99", cadence: "per year", features: PRO_FEATURES },
  {
    tier: "front_office",
    interval: "annual",
    label: "Annual",
    price: "$99.99",
    cadence: "per year",
    features: FRONT_OFFICE_FEATURES,
  },
];

function setWindowLocation() {
  const location = { href: "" };
  Object.defineProperty(window, "location", { value: location, writable: true, configurable: true });
  return location;
}

describe("PremiumContent", () => {
  beforeEach(() => {
    vi.mocked(api.startBillingCheckout).mockReset();
    vi.mocked(api.openBillingPortal).mockReset();
  });

  it("lists the plans as a selector (annual first, the real saving badge), and monthly switches the purchase bar", () => {
    render(<PremiumContent entitlement="free" plans={PLANS} publishableKey="pk_test_123" />);

    // Annual is preselected, with the real saving: 1 - 59.99 / (9.99 * 12) = 50%, and 59.99 / 12 = $5.00 a month.
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios[0]).toHaveTextContent(/Annual/);
    expect(radios[0]).toHaveTextContent("Save 50%");
    expect(radios[0]).toHaveTextContent("About $5.00 a month, billed yearly");
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    expect(radios[1]).toHaveTextContent("$9.99");
    expect(radios[1]).toHaveAttribute("aria-checked", "false");
    const bar = screen.getAllByTestId("plan-checkout")[0];
    expect(bar).toHaveTextContent("$59.99");
    fireEvent.click(radios[1]);
    expect(screen.getAllByRole("radio")[1]).toHaveAttribute("aria-checked", "true");
    expect(within(screen.getAllByTestId("plan-checkout")[0]).getByText("$9.99")).toBeInTheDocument();
    expect(screen.getAllByTestId("plan-checkout")[0]).not.toHaveTextContent("$59.99");
    // Front Office is not for sale: never shown, even though the server listed it.
    expect(screen.queryByText("$99.99")).not.toBeInTheDocument();
    expect(screen.queryByText(/Front Office/)).not.toBeInTheDocument();
    expect(screen.queryByText("Manage Billing")).not.toBeInTheDocument();
  });

  it("sells the outcome: one glass card with the weekly rows (Free against Pro) from the real rows, and the short rest open, no tap needed", () => {
    render(<PremiumContent entitlement="free" plans={PLANS} publishableKey="pk_test_123" />);

    const preview = screen.getByTestId("pro-preview");
    expect(screen.getByRole("heading", { level: 1, name: "Make the right call every week" })).toBeInTheDocument();
    expect(preview.querySelectorAll("li")).toHaveLength(6); // the three weekly rows, then the three more-with-Pro rows, all open
    expect(within(preview).getByText("Free: top 4")).toBeInTheDocument();
    expect(within(preview).getByText("Every idea")).toBeInTheDocument();
    expect(within(preview).getByText("Free: priority adds")).toBeInTheDocument();
    // No invented sample players, no retired table.
    expect(screen.queryByText("Sample players shown.")).not.toBeInTheDocument();
    expect(screen.queryByText("Compare plans")).not.toBeInTheDocument();
    expect(screen.queryByText("Priority support")).not.toBeInTheDocument();
    const more = screen.getByTestId("pro-comparison");
    expect(within(more).getByRole("button", { name: /Show less/ })).toHaveAttribute("aria-expanded", "true");
    expect(within(more).getByText("Saved leagues")).toBeInTheDocument();
    expect(within(more).getByText("Free: 1 league")).toBeInTheDocument();
    expect(within(more).getByText("Unlimited")).toBeInTheDocument();
  });

  it("links terms, subscription terms and privacy and offers help", () => {
    render(<PremiumContent entitlement="free" plans={PLANS} publishableKey="pk_test_123" />);
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/legal/terms");
    expect(screen.getByRole("link", { name: "Subscription Terms" })).toHaveAttribute("href", "/legal/subscription_terms");
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/legal/privacy");
    expect(screen.getByTestId("help-link")).toBeInTheDocument();
  });

  it("shows the subscriber state for a premium account: status, Manage billing, what they have, and no second Pro checkout", () => {
    render(<PremiumContent entitlement="premium" plans={PLANS} publishableKey="pk_test_123" />);

    expect(screen.getByRole("heading", { level: 1, name: "You're on Pro" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Manage Billing" })).toBeInTheDocument();
    const have = screen.getByTestId("pro-have");
    expect(within(have).getByText("Your full briefing")).toBeInTheDocument();
    expect(within(have).getAllByTestId("photo-row").length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByTestId("pro-preview")).not.toBeInTheDocument();
    // Pro plans are not sold again to a subscriber, and Front Office is not for sale, so there is nothing else to offer.
    expect(screen.queryByText("$59.99")).not.toBeInTheDocument();
    expect(screen.queryByText("Other plans")).not.toBeInTheDocument();
    expect(screen.queryByText("$99.99")).not.toBeInTheDocument();
    expect(screen.queryByText(/Front Office/)).not.toBeInTheDocument();
  });

  it("sends a store-billed Pro subscriber to the App Store and Google Play, never the Stripe portal", () => {
    render(<PremiumContent entitlement="premium" plans={PLANS} publishableKey="pk_test_123" billingSource="store" />);
    expect(screen.queryByRole("button", { name: /Manage/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "App Store" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Google Play" })).toBeInTheDocument();
    expect(screen.getByText(/billed by the App Store or Google Play/)).toBeInTheDocument();
  });

  // Zach, 2026-10-19: "We need to try to embed stripe so theres not a
  // million redirectes" — Subscribe now opens Stripe's embedded Checkout
  // in place instead of redirecting the whole browser away.
  it("opens the embedded checkout modal after Subscribe, requesting embedded ui_mode", async () => {
    vi.mocked(api.startBillingCheckout).mockResolvedValue({
      ok: true,
      client_secret: "cs_test_embedded_123",
    });
    render(<PremiumContent entitlement="free" plans={PLANS} publishableKey="pk_test_123" />);

    fireEvent.click(screen.getAllByRole("button", { name: "Subscribe" })[0]);

    expect(await screen.findByLabelText("Close Checkout")).toBeInTheDocument();
    expect(api.startBillingCheckout).toHaveBeenCalledWith("pro", "annual", undefined, "embedded");
  });

  it("guest sees account-required gate instead of a checkout button and never calls checkout", () => {
    authState.isGuest = true;
    try {
      render(<PremiumContent entitlement="free" plans={PLANS} publishableKey="pk_test_123" />);
      expect(screen.getAllByText("Create an account to subscribe.").length).toBeGreaterThan(0);
      expect(screen.queryByRole("button", { name: "Subscribe" })).toBeNull();
      fireEvent.click(screen.getAllByRole("button", { name: "Create account" })[0]);
      expect(screen.getAllByLabelText("Continue with Google").length).toBeGreaterThan(0);
      expect(api.startBillingCheckout).not.toHaveBeenCalled();
    } finally {
      authState.isGuest = false;
    }
  });

  it("handles a server account_required error defensively by showing the gate", async () => {
    vi.mocked(api.startBillingCheckout).mockRejectedValue(
      new ApiError(403, "Create an account to subscribe.", "account_required"),
    );
    render(<PremiumContent entitlement="free" plans={PLANS} publishableKey="pk_test_123" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Subscribe" })[0]);
    expect((await screen.findAllByText("Create an account to subscribe.")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows an error instead of redirecting when checkout fails to start", async () => {
    setWindowLocation();
    vi.mocked(api.startBillingCheckout).mockRejectedValue(new Error("Could not start checkout."));
    render(<PremiumContent entitlement="free" plans={PLANS} publishableKey="pk_test_123" />);

    fireEvent.click(screen.getAllByRole("button", { name: "Subscribe" })[0]);

    expect(await screen.findByText("Could not start checkout.")).toBeInTheDocument();
  });

  it("redirects to the real billing portal URL after Manage billing", async () => {
    const location = setWindowLocation();
    vi.mocked(api.openBillingPortal).mockResolvedValue({
      ok: true,
      portal_url: "https://billing.stripe.com/p/session_abc",
    });
    render(<PremiumContent entitlement="premium" plans={PLANS} publishableKey="pk_test_123" />);

    fireEvent.click(screen.getByRole("button", { name: "Manage Billing" }));

    await waitFor(() => expect(location.href).toBe("https://billing.stripe.com/p/session_abc"));
  });

  it("never shows a free trial on web, even when the server still reports one", () => {
    render(
      <PremiumContent entitlement="free" plans={PLANS} publishableKey="pk" {...({ trial: { days: 3, eligible: true } } as object)} />,
    );
    expect(screen.queryByText(/free trial/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /free trial/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Subscribe" }).length).toBeGreaterThan(0);
  });

  it("shows the trial end date while trialing", () => {
    const end = new Date(Date.now() + 2 * 86400000).toISOString();
    render(<PremiumContent entitlement="premium" plans={PLANS} publishableKey="pk" trialEndsAt={end} />);
    expect(screen.getByText(/^Trial ends /)).toBeInTheDocument();
  });

  it("lists every gated row without a tap, with the server's Free and Pro text, and folds on Show less", () => {
    render(<PremiumContent entitlement="free" plans={PLANS} publishableKey="pk_test_123" />);
    expect(screen.getByTestId("pro-comparison").tagName).toBe("DIV");
    expect(screen.getByText("Free: first 2")).toBeTruthy();
    expect(screen.getByText("Every idea")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Show less/ }));
    expect(screen.getByRole("button", { name: /Show more/ })).toHaveAttribute("aria-expanded", "false");
  });
});
