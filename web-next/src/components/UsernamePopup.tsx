"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/Button";
import { Input } from "@/components/Input";
import { Chip } from "@/components/ui/Chip";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { api } from "@/lib/api";
import {
  CHECK_DELAY_MS,
  USERNAME_COPY,
  USERNAME_MAX,
  canSave,
  cleanUsernameInput,
  createLatest,
  ideaNames,
  localView,
  nextChangeText,
  viewFromCheck,
  worthChecking,
  type CheckView,
  type UsernameMe,
} from "@/lib/simUsername";

export function UsernamePopup({ open, buttonLabel, current, onDone }: { open: boolean; buttonLabel: string; current?: UsernameMe | null; onDone: (saved: boolean, me?: UsernameMe) => void }) {
  return open ? <PopupBody buttonLabel={buttonLabel} current={current} onDone={onDone} /> : null;
}

/**
 * "Pick a username": the shared sheet (a bottom sheet on a phone, a centered dialog on a computer) with an @ field, a live check about 400 ms after
 * typing stops (a stale answer is ignored), three ideas while the field is empty, and a Save button named by the caller ("Save and join",
 * "Save and create", "Save"). Twin: mobile/src/components/UsernamePopup.tsx. Logic and text: lib/simUsername.ts.
 *
 * `onDone(saved)`: true once a username is saved (or the service is down, which never blocks), false when it was closed.
 */
function PopupBody({ buttonLabel, current, onDone }: { buttonLabel: string; current?: UsernameMe | null; onDone: (saved: boolean, me?: UsernameMe) => void }) {
  const [text, setText] = useState("");
  const [view, setView] = useState<CheckView>(localView(""));
  const [ideas, setIdeas] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(createLatest());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const finished = useRef(false);

  // Ideas are asked for once, when the popup opens (a closed popup is not mounted, so every opening starts empty).
  useEffect(() => {
    const pending = latest.current;
    let live = true;
    api.getUsernameSuggestions().then((out) => live && setIdeas(ideaNames(out)), () => live && setIdeas([]));
    return () => {
      live = false;
      pending.cancel();
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const change = (raw: string) => {
    const next = cleanUsernameInput(raw).slice(0, USERNAME_MAX + 4);
    setText(next);
    setError("");
    latest.current.cancel(); // whatever is still on its way back is for an older text
    if (timer.current) clearTimeout(timer.current);
    setView(localView(next));
    if (!worthChecking(next)) return;
    timer.current = setTimeout(() => {
      const id = latest.current.begin();
      setView({ kind: "checking", message: USERNAME_COPY.checking, suggestions: [] });
      api.checkUsername(next).then(
        (out) => latest.current.isCurrent(id) && setView(viewFromCheck(next, out)),
        () => latest.current.isCurrent(id) && setView(viewFromCheck(next, null)),
      );
    }, CHECK_DELAY_MS);
  };

  const finish = (saved: boolean, me?: UsernameMe) => {
    if (finished.current) return;
    finished.current = true;
    onDone(saved, me);
  };

  const save = async () => {
    if (saving || !canSave(text, view)) return;
    setSaving(true);
    setError("");
    try {
      const out = await api.setUsername(text);
      if (out.ok) return finish(true, out);
      if (out.reason === "unavailable") return finish(true); // the service is down: never block the action
      if (out.reason === "taken") setView({ kind: "taken", message: USERNAME_COPY.takenJustNow, suggestions: ideas });
      else setError(out.message || USERNAME_COPY.saveFailed);
    } catch {
      setError(USERNAME_COPY.saveFailed);
    }
    setSaving(false);
  };

  const when = nextChangeText(current);
  const chips = text ? view.suggestions : ideas;
  const showChips = chips.length > 0 && (view.kind === "taken" || !text);
  const helper = view.kind === "invalid" && view.message ? view.message : USERNAME_COPY.helper;
  const good = view.kind === "free";

  return (
    <Sheet
      open
      onClose={() => finish(false)}
      title={USERNAME_COPY.title}
      description={USERNAME_COPY.line}
      size="sm"
      initialFocusRef={field}
      testId="username-popup"
      footer={
        <div className="flex flex-col gap-2">
          <Button fullWidth loading={saving} disabled={!canSave(text, view)} onClick={() => void save()}>{buttonLabel}</Button>
          <p className="text-sm text-center" style={{ color: "var(--color-text-muted)" }}>{when ?? USERNAME_COPY.footer}</p>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 text-sm font-semibold">
          <div className="relative">
            <span aria-hidden="true" className="absolute top-1/2 -translate-y-1/2" style={{ left: 14, color: "var(--color-text-muted)" }}>@</span>
            <Input
              ref={field}
              value={text}
              maxLength={USERNAME_MAX + 4}
              placeholder={USERNAME_COPY.placeholder}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              invalid={view.kind === "invalid" || view.kind === "taken"}
              aria-label={USERNAME_COPY.fieldLabel}
              aria-describedby="username-status"
              style={{ paddingLeft: 32, width: "100%", ...(good ? { borderColor: "var(--color-success)" } : {}) }}
              data-testid="username-field"
              onChange={(e) => change(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
            />
          </div>
        </div>
        <div id="username-status" role="status" aria-live="polite" className="text-sm" data-testid="username-status" style={{ color: good ? "var(--color-success)" : "var(--color-text-muted)", minHeight: 20 }}>
          {good ? <><Icon name="check" size="sm" /> {view.message}</> : view.kind === "taken" || view.kind === "checking" ? view.message : helper}
        </div>
        {error ? <p role="alert" className="text-sm" data-testid="username-error">{error}</p> : null}
        {showChips ? (
          <div className="flex flex-col gap-2">
            <span className="text-sm" style={{ color: "var(--color-text-muted)" }}>{USERNAME_COPY.ideasLabel}</span>
            <div className="flex flex-wrap gap-2">
              {chips.map((name) => <Chip key={name} onPress={() => change(name)} testId="username-idea">{`@${name}`}</Chip>)}
            </div>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}
