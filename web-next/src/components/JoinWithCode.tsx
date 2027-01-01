"use client";

import { useId, useState } from "react";

import { Button } from "@/components/Button";
import { Input } from "@/components/Input";
import { Surface } from "@/components/ui/kit";
import { JOIN_LEAGUE_COPY, lobbyCodeReady, lobbyNormalizeCode } from "@/lib/simLobby";

/** THE box for a friend's league code. Every page that takes a code uses it (web twin of mobile components/JoinWithCode.tsx). */
export function JoinWithCode({ onFind }: { onFind: (code: string) => void }) {
  const id = useId();
  const [code, setCode] = useState("");
  return (
    <Surface>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (lobbyCodeReady(code)) onFind(lobbyNormalizeCode(code));
        }}
      >
        <label htmlFor={id} className="text-label font-semibold" style={{ color: "var(--color-text-secondary)" }}>{JOIN_LEAGUE_COPY.codeLabel}</label>
        <div className="flex gap-2">
          <Input id={id} className="flex-1 min-w-0" value={code} maxLength={12} autoCapitalize="characters" autoComplete="off" placeholder="K7QX2M" onChange={(e) => setCode(lobbyNormalizeCode(e.target.value))} />
          <Button type="submit" variant="secondary" disabled={!lobbyCodeReady(code)}>{JOIN_LEAGUE_COPY.find}</Button>
        </div>
      </form>
    </Surface>
  );
}
