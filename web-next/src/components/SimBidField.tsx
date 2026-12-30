"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { Input } from "@/components/Input";
import { muted } from "@/components/SimLeagueParts";
import { BID_LABEL, BID_STEP, bidFrom, bidHint, bidStep } from "@/lib/simFriendWaivers";

/**
 * A waiver bid: a whole number from 0 to what is left, typed or stepped by 5. A number typed above the limit is held at the limit and the
 * line under the field says why, so nobody ends up with a bid the server would refuse. Mobile twin: components/SimBidField.tsx.
 */
export function SimBidField({ value, max, onChange }: { value: string; max: number; onChange: (text: string) => void }) {
  const [message, setMessage] = useState("");
  const current = bidFrom(value, max).value;
  const change = (raw: string) => {
    const next = bidFrom(raw, max);
    setMessage(next.message);
    onChange(next.text);
  };
  const step = (dir: 1 | -1) => {
    setMessage("");
    onChange(String(bidStep(current, dir, max)));
  };
  return (
    <div className="flex flex-col gap-2" data-testid="sim-bid-field">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-semibold">{BID_LABEL}</span>
        <span className="flex items-center gap-2" role="group" aria-label={BID_LABEL}>
          <Button size="sm" variant="secondary" aria-label={`Lower the bid by ${BID_STEP}`} disabled={(current ?? 0) <= 0} onClick={() => step(-1)}>-</Button>
          <Input className="flex-1 text-center" aria-label={BID_LABEL} inputMode="numeric" autoComplete="off" value={value} placeholder="0" invalid={message !== "" && current === null} onChange={(e) => change(e.target.value)} />
          <Button size="sm" variant="secondary" aria-label={`Raise the bid by ${BID_STEP}`} disabled={(current ?? 0) >= max} onClick={() => step(1)}>+</Button>
        </span>
      </div>
      <p className="text-sm" role="status" style={muted} data-testid="sim-bid-note">{message || bidHint(max)}</p>
    </div>
  );
}
