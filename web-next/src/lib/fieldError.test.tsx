import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Input } from "@/components/Input";
import { useFieldError } from "@/lib/fieldError";

function Field({ message }: { message: string | null }) {
  const f = useFieldError(message);
  return (
    <>
      <Input aria-label="Email" {...f.field} />
      {message ? <p {...f.error}>{message}</p> : null}
    </>
  );
}

describe("useFieldError", () => {
  it("leaves a fresh field alone", () => {
    render(<Field message={null} />);
    const input = screen.getByLabelText("Email");
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).not.toHaveAttribute("aria-describedby");
  });

  it("marks the field invalid and points it at the message, which is an alert", () => {
    const { rerender } = render(<Field message={null} />);
    rerender(<Field message="Enter a valid email." />);
    const input = screen.getByLabelText("Email");
    const alert = screen.getByRole("alert");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", alert.id);
    expect(input).toHaveAccessibleDescription("Enter a valid email.");
    rerender(<Field message={null} />);
    expect(screen.getByLabelText("Email")).not.toHaveAttribute("aria-invalid");
  });
});
