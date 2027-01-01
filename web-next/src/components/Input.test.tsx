import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { PasswordInput } from "./Input";

it("the password stays hidden until Show is tapped, and the label still names the field", () => {
  render(
    <label>
      Password
      <PasswordInput label="Password" defaultValue="secret" />
    </label>,
  );
  const field = screen.getByLabelText("Password");
  expect(field).toHaveAttribute("type", "password");
  fireEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect(field).toHaveAttribute("type", "text");
  fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
  expect(field).toHaveAttribute("type", "password");
});
