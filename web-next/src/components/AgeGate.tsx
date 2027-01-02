"use client";

import { useState } from "react";

import { BRAND_NAME as PRODUCT_NAME } from "@/lib/brand";
import { Button } from "@/components/Button";
import { Input } from "@/components/Input";
import { useFieldError } from "@/lib/fieldError";
import { AGE_BLOCKED_MESSAGE } from "@/lib/ageBlock";
import { isAgeBlocked, setAgeBlocked } from "@/lib/ageGateStorage";

/**
 * Ports modules/age_gate.py's web COPPA gate: a neutral date-of-birth
 * entry, not an "I am 13+" checkbox (a self-attestation checkbox reads as
 * coaching the answer, not a real age check). Nothing about the entered
 * date of birth is persisted anywhere. An under-13 answer keeps only the time
 * it was given, in this browser (lib/ageBlock.ts), so a reload and another
 * birthday does not get past it.
 */

const MINIMUM_AGE = 13;

function calculateAge(birthDate: Date, today: Date = new Date()): number {
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDay = [today.getMonth(), today.getDate()];
  const birthMonthDay = [birthDate.getMonth(), birthDate.getDate()];
  if (monthDay[0] < birthMonthDay[0] || (monthDay[0] === birthMonthDay[0] && monthDay[1] < birthMonthDay[1])) {
    age -= 1;
  }
  return age;
}

export function AgeGate({ onConfirmed, buttonLabel = "Confirm date of birth", buttonVariant = "primary", fullWidth = false }: { onConfirmed: () => void; buttonLabel?: string; buttonVariant?: "primary" | "secondary"; fullWidth?: boolean }) {
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [year, setYear] = useState("");
  const [blocked, setBlocked] = useState(isAgeBlocked);
  const [error, setError] = useState<string | null>(null);
  const fieldError = useFieldError(error);

  if (blocked) {
    return (
      <p role="alert" className="text-sm" style={{ color: "var(--color-danger)" }}>
        {AGE_BLOCKED_MESSAGE}
      </p>
    );
  }

  // Not a <form>: SignInForm (and any other caller) may sit inside a form, and a form inside a form is invalid markup whose
  // submit bubbles into the outer one. Enter in a box and the button run the same check; neither submits anything.
  const handleSubmit = () => {
    const m = Number(month);
    const d = Number(day);
    const y = Number(year);
    const birthDate = new Date(y, m - 1, d);
    const isValid =
      month.length > 0 &&
      day.length > 0 &&
      year.length === 4 &&
      birthDate.getMonth() === m - 1 &&
      birthDate.getDate() === d &&
      y >= 1900 &&
      birthDate <= new Date();

    if (!isValid) {
      setError("Enter a valid date of birth.");
      return;
    }
    if (calculateAge(birthDate) < MINIMUM_AGE) {
      setAgeBlocked();
      setBlocked(true);
      return;
    }
    setError(null);
    onConfirmed();
  };

  // Enter in a box checks the date too, and never reaches a form this sits in.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    handleSubmit();
  };
  const box = "w-16 px-2 text-center";

  return (
    <div role="group" aria-label="Date of birth" onKeyDown={onKeyDown} className="flex flex-col gap-3">
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        You must be at least {MINIMUM_AGE} to use {PRODUCT_NAME}. Enter your date of birth. It is not stored.
      </p>
      <div className="flex gap-2">
        <Input
          aria-label="Birth month"
          placeholder="MM"
          inputMode="numeric"
          maxLength={2}
          value={month}
          onChange={(event) => setMonth(event.target.value.replace(/\D/g, ""))}
          className={box}
          {...fieldError.field}
        />
        <Input
          aria-label="Birth day"
          placeholder="DD"
          inputMode="numeric"
          maxLength={2}
          value={day}
          onChange={(event) => setDay(event.target.value.replace(/\D/g, ""))}
          className={box}
          {...fieldError.field}
        />
        <Input
          aria-label="Birth year"
          placeholder="YYYY"
          inputMode="numeric"
          maxLength={4}
          value={year}
          onChange={(event) => setYear(event.target.value.replace(/\D/g, ""))}
          className="w-20 px-2 text-center"
          {...fieldError.field}
        />
      </div>
      {error ? (
        <p {...fieldError.error} className="text-xs" style={{ color: "var(--color-warning)" }}>
          {error}
        </p>
      ) : null}
      <Button type="button" variant={buttonVariant} fullWidth={fullWidth} onClick={handleSubmit}>
        {buttonLabel}
      </Button>
    </div>
  );
}
