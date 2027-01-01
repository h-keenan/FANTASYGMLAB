"use client";

import { useId } from "react";

/**
 * The one way to tie an error message to the field it is about (web only). The message is announced by its own role="alert";
 * this adds what a screen reader needs when the person comes back to the field: aria-invalid, and aria-describedby pointing at
 * the message, so the field reads as "Email, invalid entry, Enter a valid email".
 *
 *   const email = useFieldError(error);
 *   <Input {...email.field} ... />
 *   {error ? <p {...email.error}>{error}</p> : null}
 *
 * Nothing changes visually. `field` is empty while there is no message, so a fresh field is not marked invalid. Several fields
 * about one message (the three date-of-birth boxes) can all spread the same `field`.
 */
export function useFieldError(message: string | null | undefined) {
  const id = useId();
  const has = Boolean(message);
  return {
    /** Spread on every input, select or textarea the message is about. */
    field: (has ? { "aria-invalid": true, "aria-describedby": id } : {}) as { "aria-invalid"?: true; "aria-describedby"?: string },
    /** Spread on the element that shows the message (the element keeps its own className and text). */
    error: { id, role: "alert" as const },
  };
}
