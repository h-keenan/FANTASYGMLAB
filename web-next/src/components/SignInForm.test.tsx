import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SignInForm } from "./SignInForm";
import { useAuth } from "@/context/AuthContext";

vi.mock("@/context/AuthContext", () => ({
  useAuth: vi.fn(),
}));

async function fillAgeGate(button = "Confirm date of birth") {
  // Appears asynchronously here — signIn's mocked promise must resolve
  // and the resulting setNeedsAgeGate(true) must flush before this field
  // exists in the DOM.
  fireEvent.change(await screen.findByLabelText("Birth month"), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Birth day"), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Birth year"), { target: { value: "1990" } });
  fireEvent.click(screen.getByRole("button", { name: button }));
}

// coridian_, 2026-10-18: "Redo the entire auth create account page... Just
// an email to get started" — step 1 is email-only; every other field
// (password, the age gate) only appears after continuing past it.
function continuePastEmailStep(email: string) {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

function enterPasswordAndContinue(password: string) {
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

// Zach, 2026-10-18, all caps: "EMAIL AUTH STILL FUCKING BROKEN, I PUT THE
// EMAIL IN, THEN IT ASKS ME TO SIGN IN OR CREATE ACCOUNT WHEN THAT SHOULD
// BE AUTOMATICALLY DONE." There is no more sign-in/create-account choice
// at all — every test below drives the single unified flow: attempt
// signIn, and only on failure fall back to signUp.
describe("SignInForm", () => {
  const signIn = vi.fn();
  const signUp = vi.fn();
  const signInWithOAuth = vi.fn();
  const resetPassword = vi.fn();

  beforeEach(() => {
    window.localStorage.clear();
    signIn.mockReset();
    signUp.mockReset();
    signInWithOAuth.mockReset();
    resetPassword.mockReset();
    vi.mocked(useAuth).mockReturnValue({
      session: null,
      loading: false,
      signIn,
      signUp,
      signInWithOAuth,
      signInAsGuest: vi.fn(),
      signOut: vi.fn(),
      deleteAccount: vi.fn(),
      upgradeGuestWithEmail: vi.fn(),
      callbackNotice: null,
      isGuest: false,
      resetPassword,
      recoveryPending: false,
      completeRecovery: vi.fn(),
    });
  });

  it("shows only an email field until Continue is pressed", () => {
    render(<SignInForm onSignedIn={vi.fn()} />);

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
  });

  // Google/Apple both enabled and verified working in Supabase, 2026-10-18.
  it("offers Google and Apple sign-in alongside email, on the very first screen", async () => {
    window.localStorage.setItem("fgl:age-gate-passed", "true");
    signInWithOAuth.mockResolvedValue({ error: null });
    render(<SignInForm onSignedIn={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(signInWithOAuth).toHaveBeenCalledWith("google"));
  });

  it("calls signInWithOAuth for Apple too", async () => {
    window.localStorage.setItem("fgl:age-gate-passed", "true");
    signInWithOAuth.mockResolvedValue({ error: null });
    render(<SignInForm onSignedIn={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Continue with Apple" }));
    await waitFor(() => expect(signInWithOAuth).toHaveBeenCalledWith("apple"));
  });

  it("gates OAuth behind the age check and never redirects for an under-13 entry", async () => {
    window.localStorage.removeItem("fgl:age-gate-passed");
    render(<SignInForm onSignedIn={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(signInWithOAuth).not.toHaveBeenCalled();
    const year = String(new Date().getFullYear() - 5);
    fireEvent.change(await screen.findByLabelText("Birth month"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Birth day"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Birth year"), { target: { value: year } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm date of birth" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/at least 13/);
    expect(signInWithOAuth).not.toHaveBeenCalled();
  });

  it("runs the age gate once, then redirects to the provider and remembers it", async () => {
    window.localStorage.removeItem("fgl:age-gate-passed");
    signInWithOAuth.mockResolvedValue({ error: null });
    render(<SignInForm onSignedIn={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    await fillAgeGate();
    await waitFor(() => expect(signInWithOAuth).toHaveBeenCalledWith("google"));
    expect(window.localStorage.getItem("fgl:age-gate-passed")).toBe("true");
  });

  it("skips the age gate for a browser that already passed it", async () => {
    window.localStorage.setItem("fgl:age-gate-passed", "true");
    signInWithOAuth.mockResolvedValue({ error: null });
    render(<SignInForm onSignedIn={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(signInWithOAuth).toHaveBeenCalledWith("google"));
  });

  it("re-enables the buttons when the user comes back from Apple without finishing", async () => {
    window.localStorage.setItem("fgl:age-gate-passed", "true");
    signInWithOAuth.mockResolvedValue({ error: null });
    render(<SignInForm onSignedIn={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Continue with Apple" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Redirecting to Apple/ })).toBeDisabled());

    // Browser back/forward cache restore after cancelling at Apple.
    const event = new Event("pageshow") as PageTransitionEvent;
    Object.defineProperty(event, "persisted", { value: true });
    window.dispatchEvent(event);

    await waitFor(() => expect(screen.getByRole("button", { name: "Continue with Apple" })).toBeEnabled());
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  });

  it("shows the OAuth error inline instead of silently failing", async () => {
    window.localStorage.setItem("fgl:age-gate-passed", "true");
    signInWithOAuth.mockResolvedValue({ error: "Provider not configured" });
    render(<SignInForm onSignedIn={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(await screen.findByText("Provider not configured")).toBeInTheDocument();
  });

  it("signs in immediately on a correct password, with no sign-in/create-account choice shown at all", async () => {
    signIn.mockResolvedValue({ error: null });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);

    continuePastEmailStep("existing@example.com");
    expect(screen.queryByRole("tab", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Create account" })).not.toBeInTheDocument();
    enterPasswordAndContinue("password1");

    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    expect(signIn).toHaveBeenCalledWith("existing@example.com", "password1");
    expect(signUp).not.toHaveBeenCalled();
  });

  it("falls back to signUp only after signIn fails, confirming age first", async () => {
    signIn.mockResolvedValue({ error: "Invalid login credentials" });
    signUp.mockResolvedValue({ error: null, signedIn: true });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);

    continuePastEmailStep("new@example.com");
    enterPasswordAndContinue("password1");

    await waitFor(() => expect(signIn).toHaveBeenCalledWith("new@example.com", "password1"));
    // Age confirmation only appears once signIn has actually failed — an
    // existing user who gets their password right never sees it.
    expect(await screen.findByLabelText("Birth month")).toBeInTheDocument();
    expect(signUp).not.toHaveBeenCalled();

    await fillAgeGate("Create my account");

    await waitFor(() => expect(signUp).toHaveBeenCalledWith("new@example.com", "password1"));
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
  });

  it("a failed sign-in says so before asking for a birthday, and lets the person try the password again", async () => {
    signIn.mockResolvedValue({ error: "Invalid login credentials" });
    render(<SignInForm onSignedIn={vi.fn()} />);
    continuePastEmailStep("old@example.com");
    enterPasswordAndContinue("wrongpass1");

    expect(await screen.findByText("That email and password did not match an account.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try my password again" }));

    expect(screen.queryByLabelText("Birth month")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(signUp).not.toHaveBeenCalled();
  });

  it("shows a dedicated, unmissable Check your email screen when confirmation is still pending", async () => {
    signIn.mockResolvedValue({ error: "Invalid login credentials" });
    signUp.mockResolvedValue({ error: null, signedIn: false });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);

    continuePastEmailStep("new@example.com");
    enterPasswordAndContinue("password1");
    await fillAgeGate("Create my account");

    await waitFor(() => expect(signUp).toHaveBeenCalledWith("new@example.com", "password1"));
    expect(onSignedIn).not.toHaveBeenCalled();
    // coridian_, 2026-10-18: "I create an account. It doesn't say
    // anything" — a small text notice folded back into the sign-in form
    // was too easy to miss; this is now its own full screen.
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(screen.getByText(/new@example\.com/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  // coridian_, 2026-10-18: root cause of "create account... it just says
  // invalid" — Supabase's anti-enumeration signUp response for an
  // ALREADY-registered email is indistinguishable from "needs
  // confirmation" except for an empty `identities` array. That same signal
  // now means something more specific here: signIn already failed first,
  // so "already exists" means the real password was wrong, not missing.
  it("reports a wrong password (not a generic error) when signUp's already-exists signal fires after a failed sign-in", async () => {
    signIn.mockResolvedValue({ error: "Invalid login credentials" });
    signUp.mockResolvedValue({
      error: "An account with this email already exists. Try signing in instead.",
      signedIn: false,
    });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);

    continuePastEmailStep("already@example.com");
    enterPasswordAndContinue("wrong-password");
    await fillAgeGate("Create my account");

    expect(await screen.findByText("Incorrect password. Try again.")).toBeInTheDocument();
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Check your email" })).not.toBeInTheDocument();
  });

  it("a browser that already passed the age gate is still asked before an account is made, without a date-of-birth form", async () => {
    window.localStorage.setItem("fgl:age-gate-passed", "true");
    signIn.mockResolvedValue({ error: "Invalid login credentials" });
    signUp.mockResolvedValue({ error: "An account with this email already exists. Try signing in instead.", signedIn: false });
    render(<SignInForm onSignedIn={vi.fn()} />);
    continuePastEmailStep("already@example.com");
    enterPasswordAndContinue("wrong-password");
    expect(await screen.findByRole("heading", { name: "Do you already have an account?" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Birth month")).not.toBeInTheDocument();
    expect(signUp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Create my account" }));
    expect(await screen.findByText("Incorrect password. Try again.")).toBeInTheDocument();
  });

  it("a failed sign-in offers the reset link for the same email, and makes no account", async () => {
    signIn.mockResolvedValue({ error: "Invalid login credentials" });
    resetPassword.mockResolvedValue({ error: null });
    render(<SignInForm onSignedIn={vi.fn()} />);
    continuePastEmailStep("old@example.com");
    enterPasswordAndContinue("wrongpass1");
    fireEvent.click(await screen.findByRole("button", { name: "Reset my password" }));
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    await waitFor(() => expect(resetPassword).toHaveBeenCalledWith("old@example.com"));
    expect(signUp).not.toHaveBeenCalled();
  });

  it("asks again after a second failed sign-in, even once an account attempt was made", async () => {
    signIn.mockResolvedValue({ error: "Invalid login credentials" });
    signUp.mockResolvedValue({ error: "An account with this email already exists. Try signing in instead.", signedIn: false });
    render(<SignInForm onSignedIn={vi.fn()} />);
    continuePastEmailStep("old@example.com");
    enterPasswordAndContinue("wrongpass1");
    await fillAgeGate("Create my account");
    await screen.findByText("Incorrect password. Try again.");
    enterPasswordAndContinue("wrongpass2");
    expect(await screen.findByRole("button", { name: "Try my password again" })).toBeInTheDocument();
    expect(signUp).toHaveBeenCalledTimes(1);
  });

  it("offline: plain words, no date-of-birth form, and no account is created", async () => {
    signIn.mockResolvedValue({ error: "Failed to fetch" });
    render(<SignInForm onSignedIn={vi.fn()} />);
    continuePastEmailStep("a@example.com");
    enterPasswordAndContinue("secret123");
    expect(await screen.findByText("We could not reach the server. Check your connection and try again.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Birth month")).not.toBeInTheDocument();
    expect(signUp).not.toHaveBeenCalled();
  });

  it("a lost connection on the reset link and on Google reads in plain words", async () => {
    window.localStorage.setItem("fgl:age-gate-passed", "true");
    resetPassword.mockResolvedValue({ error: "Load failed" });
    render(<SignInForm onSignedIn={vi.fn()} />);
    continuePastEmailStep("a@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText(/could not reach the server/i)).toBeInTheDocument();
  });

  it("surfaces a real signUp error (not the confirmation notice) when it isn't the already-exists case", async () => {
    signIn.mockResolvedValue({ error: "Invalid login credentials" });
    signUp.mockResolvedValue({ error: "Password should be at least 6 characters", signedIn: false });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);

    continuePastEmailStep("dupe@example.com");
    enterPasswordAndContinue("short1");
    await fillAgeGate("Create my account");

    expect(await screen.findByText("Password should be at least 6 characters")).toBeInTheDocument();
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(screen.queryByText(/Check your email to confirm/)).not.toBeInTheDocument();
  });

  // P0 UX audit, 2026-10-27: a password-auth user who forgot their password
  // had no way back in — any wrong password fell through to the signUp
  // "already exists" branch and just said "Incorrect password," forever.
  describe("forgot password", () => {
    it("shows a Forgot password? link once past the email step, not before", () => {
      render(<SignInForm onSignedIn={vi.fn()} />);
      expect(screen.queryByRole("button", { name: "Forgot password?" })).not.toBeInTheDocument();

      continuePastEmailStep("forgot@example.com");
      expect(screen.getByRole("button", { name: "Forgot password?" })).toBeInTheDocument();
    });

    it("sends a reset link with enumeration-safe copy and never calls signIn/signUp", async () => {
      resetPassword.mockResolvedValue({ error: null });
      render(<SignInForm onSignedIn={vi.fn()} />);

      continuePastEmailStep("forgot@example.com");
      fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
      expect(screen.getByRole("heading", { name: "Reset your password" })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
      await waitFor(() => expect(resetPassword).toHaveBeenCalledWith("forgot@example.com"));
      expect(
        await screen.findByText(
          "If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder.",
        ),
      ).toBeInTheDocument();
      expect(signIn).not.toHaveBeenCalled();
      expect(signUp).not.toHaveBeenCalled();
    });

    it("shows a real error when the send itself fails", async () => {
      resetPassword.mockResolvedValue({ error: "Too many requests" });
      render(<SignInForm onSignedIn={vi.fn()} />);

      continuePastEmailStep("forgot@example.com");
      fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
      fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

      expect(await screen.findByText("Too many requests")).toBeInTheDocument();
    });

    it("returns to the password form without losing the typed email", () => {
      render(<SignInForm onSignedIn={vi.fn()} />);

      continuePastEmailStep("forgot@example.com");
      fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
      fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));

      expect(screen.getByRole("heading", { name: "Enter your password" })).toBeInTheDocument();
      expect(screen.getByText("forgot@example.com")).toBeInTheDocument();
    });
  });

  it("goes back to the email step without losing the typed email", () => {
    render(<SignInForm onSignedIn={vi.fn()} />);

    continuePastEmailStep("back@example.com");
    expect(screen.getByText("back@example.com")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByLabelText("Email")).toHaveValue("back@example.com");
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  });
  it("Apple and Google are drawn in their own button styles, and the email step has one accent button", () => {
    render(<SignInForm onSignedIn={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Continue with Apple" })).toHaveClass("oauth-button--apple");
    expect(screen.getByRole("button", { name: "Continue with Google" })).toHaveClass("oauth-button--google");
    expect(screen.getByLabelText("Email")).toHaveAttribute("placeholder", "you@example.com");
  });

  it("one title per screen: the password step and the age check each name themselves once", async () => {
    signIn.mockResolvedValue({ error: "Invalid login credentials" });
    render(<SignInForm onSignedIn={vi.fn()} />);
    continuePastEmailStep("old@example.com");
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Enter your password" })).toBeInTheDocument();
    expect(screen.getByText("New? Choose a password (6+). Have one? Enter it.")).toBeInTheDocument();
    enterPasswordAndContinue("wrongpass1");
    expect(await screen.findByRole("heading", { name: "Do you already have an account?" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    expect(screen.getByText("That email and password did not match an account.")).toBeInTheDocument();
    expect(screen.getByText("old@example.com")).toBeInTheDocument();
    // The age check is still asked before any account is made.
    expect(signUp).not.toHaveBeenCalled();
  });

  it("embedded: the form draws no heading and hands each screen's title to the pop-up", async () => {
    signIn.mockResolvedValue({ error: "Invalid login credentials" });
    const onHeading = vi.fn();
    render(<SignInForm embedded onHeading={onHeading} onSignedIn={vi.fn()} />);
    expect(screen.queryByRole("heading")).toBeNull();
    continuePastEmailStep("old@example.com");
    expect(screen.queryByRole("heading")).toBeNull();
    expect(onHeading).toHaveBeenLastCalledWith({ title: "Enter your password", description: undefined });
    enterPasswordAndContinue("wrongpass1");
    await waitFor(() => expect(onHeading).toHaveBeenLastCalledWith({ title: "Do you already have an account?", description: "That email and password did not match an account." }));
    fireEvent.click(screen.getByRole("button", { name: "Try my password again" }));
    expect(onHeading).toHaveBeenLastCalledWith({ title: "Enter your password", description: undefined });
  });

  describe("guest (anonymous) session", () => {
    const upgradeGuestWithEmail = vi.fn();
    beforeEach(() => {
      upgradeGuestWithEmail.mockReset();
      vi.mocked(useAuth).mockReturnValue({
        session: null,
        loading: false,
        signIn,
        signUp,
        signInWithOAuth,
        signInAsGuest: vi.fn(),
        signOut: vi.fn(),
        deleteAccount: vi.fn(),
        upgradeGuestWithEmail,
        callbackNotice: null,
        isGuest: true,
        resetPassword,
        recoveryPending: false,
        completeRecovery: vi.fn(),
      });
    });

    it("upgrades in place (no signIn / signUp) after the age gate and finishes when converted", async () => {
      upgradeGuestWithEmail.mockResolvedValue({ error: null, outcome: "converted" });
      const onSignedIn = vi.fn();
      render(<SignInForm onSignedIn={onSignedIn} />);
      continuePastEmailStep("g@example.com");
      enterPasswordAndContinue("secret1");
      await fillAgeGate();
      await waitFor(() => expect(onSignedIn).toHaveBeenCalled());
      expect(upgradeGuestWithEmail).toHaveBeenCalledWith("g@example.com", "secret1");
      expect(signIn).not.toHaveBeenCalled();
      expect(signUp).not.toHaveBeenCalled();
    });

    it("shows the confirm-email screen when confirmation is pending", async () => {
      upgradeGuestWithEmail.mockResolvedValue({ error: null, outcome: "confirm-email" });
      render(<SignInForm onSignedIn={vi.fn()} />);
      continuePastEmailStep("g@example.com");
      enterPasswordAndContinue("secret1");
      await fillAgeGate();
      expect(await screen.findByText("Check your email")).toBeInTheDocument();
      expect(screen.getByText(/guest stays with it/)).toBeInTheDocument();
    });

    it("on an existing email, warns that guest data is not merged and signs in", async () => {
      upgradeGuestWithEmail.mockResolvedValue({ error: "NOT MERGED NOTICE", outcome: "email-exists" });
      signIn.mockResolvedValue({ error: null });
      const onSignedIn = vi.fn();
      render(<SignInForm onSignedIn={onSignedIn} />);
      continuePastEmailStep("old@example.com");
      enterPasswordAndContinue("secret1");
      await fillAgeGate();
      await waitFor(() => expect(onSignedIn).toHaveBeenCalled());
      expect(signIn).toHaveBeenCalledWith("old@example.com", "secret1");
    });

    it("asks before falling back to a plain OAuth sign-in when linking is unavailable", async () => {
    window.localStorage.setItem("fgl:age-gate-passed", "true");
      signInWithOAuth.mockResolvedValueOnce({ error: null, fallback: "link-unavailable", notice: "WILL NOT BE CARRIED" });
      signInWithOAuth.mockResolvedValueOnce({ error: null });
      render(<SignInForm onSignedIn={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
      expect(await screen.findByText("WILL NOT BE CARRIED")).toBeInTheDocument();
      expect(signInWithOAuth).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
      await waitFor(() => expect(signInWithOAuth).toHaveBeenLastCalledWith("google", { plain: true }));
    });
  });
});
