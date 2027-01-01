import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AgeGate } from "./AgeGate";

function fillAndSubmit(month: string, day: string, year: string) {
  fireEvent.change(screen.getByLabelText("Birth month"), { target: { value: month } });
  fireEvent.change(screen.getByLabelText("Birth day"), { target: { value: day } });
  fireEvent.change(screen.getByLabelText("Birth year"), { target: { value: year } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm date of birth" }));
}

describe("AgeGate", () => {
  beforeEach(() => window.localStorage.clear());

  it("calls onConfirmed for a valid adult date of birth", () => {
    const onConfirmed = vi.fn();
    render(<AgeGate onConfirmed={onConfirmed} />);

    fillAndSubmit("1", "1", "1990");

    expect(onConfirmed).toHaveBeenCalledTimes(1);
  });

  it("blocks an under-13 date of birth instead of confirming", () => {
    const onConfirmed = vi.fn();
    render(<AgeGate onConfirmed={onConfirmed} />);
    const thisYear = new Date().getFullYear();

    fillAndSubmit("1", "1", String(thisYear - 10));

    expect(onConfirmed).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/must be at least/i);
  });

  it("still blocks after a reload, keeps no date of birth, and asks again a day later", () => {
    const first = render(<AgeGate onConfirmed={vi.fn()} />);
    fillAndSubmit("1", "1", String(new Date().getFullYear() - 10));
    first.unmount();

    const reload = render(<AgeGate onConfirmed={vi.fn()} />);
    expect(screen.queryByLabelText("Birth year")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(/must be at least/i);
    reload.unmount();

    expect(Object.keys(window.localStorage)).toEqual(["fgl:age-gate-blocked-at"]);
    window.localStorage.setItem("fgl:age-gate-blocked-at", String(Date.now() - 25 * 60 * 60 * 1000));
    render(<AgeGate onConfirmed={vi.fn()} />);
    expect(screen.getByLabelText("Birth year")).toBeInTheDocument();
  });

  // The real bug: SignInForm nests this inside its own <form> during
  // create-account — without stopPropagation, confirming a birthdate also
  // bubbles the submit event into that outer form, silently firing a
  // signUp/signIn call with blank email/password before the user has
  // typed anything.
  it("does not let its submit bubble into an ancestor form", () => {
    const onConfirmed = vi.fn();
    const outerSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={outerSubmit}>
        <AgeGate onConfirmed={onConfirmed} />
      </form>,
    );

    fillAndSubmit("1", "1", "1990");

    expect(onConfirmed).toHaveBeenCalledTimes(1);
    expect(outerSubmit).not.toHaveBeenCalled();
  });

  it("is not a form of its own, so it can never nest inside one", () => {
    const { container } = render(<AgeGate onConfirmed={vi.fn()} />);
    expect(container.querySelector("form")).toBeNull();
    expect(screen.getByRole("group", { name: "Date of birth" })).toBeInTheDocument();
  });

  it("uses the number keyboard on every box and keeps the three names", () => {
    render(<AgeGate onConfirmed={vi.fn()} />);
    for (const name of ["Birth month", "Birth day", "Birth year"]) {
      expect(screen.getByLabelText(name)).toHaveAttribute("inputmode", "numeric");
    }
  });

  it("Enter in a box checks the date and does not submit the outer form", () => {
    const onConfirmed = vi.fn();
    const outerSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={outerSubmit}>
        <AgeGate onConfirmed={onConfirmed} />
      </form>,
    );
    fireEvent.change(screen.getByLabelText("Birth month"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Birth day"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Birth year"), { target: { value: "1990" } });
    const notPrevented = fireEvent.keyDown(screen.getByLabelText("Birth year"), { key: "Enter" });
    expect(notPrevented).toBe(false); // default prevented: no implicit submit
    expect(onConfirmed).toHaveBeenCalledTimes(1);
    expect(outerSubmit).not.toHaveBeenCalled();
  });

  it("ties an invalid-date message to all three boxes", () => {
    render(<AgeGate onConfirmed={vi.fn()} />);
    for (const name of ["Birth month", "Birth day", "Birth year"]) expect(screen.getByLabelText(name)).not.toHaveAttribute("aria-invalid");
    fillAndSubmit("13", "40", "1990");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Enter a valid date of birth.");
    for (const name of ["Birth month", "Birth day", "Birth year"]) {
      const box = screen.getByLabelText(name);
      expect(box).toHaveAttribute("aria-invalid", "true");
      expect(box).toHaveAttribute("aria-describedby", alert.id);
    }
  });
});
