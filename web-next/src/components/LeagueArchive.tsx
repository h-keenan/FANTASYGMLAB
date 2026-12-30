"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/Button";
import { LeagueCrest } from "@/components/LeagueCrest";
import { CompactModule } from "@/components/ui/CompactModule";
import { Sheet } from "@/components/ui/Sheet";
import {
  ARCHIVE_COPY,
  archiveConfirmBody,
  archiveConfirmTitle,
  archiveMenuLabel,
  archivedFootnote,
  archivedSectionTitle,
  leagueProviderName,
  restoreButtonLabel,
  showArchivedSection,
} from "@/lib/archivedLeagues";

export type ArchiveResult = { ok: boolean; message?: string };

/**
 * The league row's action menu: a three-dot button opening a one-item menu ("Archive league"), then the confirm sheet.
 * Keyboard: Enter/Space opens, the first item takes focus, Escape closes and returns focus to the button.
 * Mobile twin: mobile/src/components/LeagueArchive.tsx.
 */
export function LeagueArchiveMenu({
  leagueId,
  leagueName,
  onArchive,
}: {
  leagueId: string;
  leagueName: string;
  onArchive: (leagueId: string) => Promise<ArchiveResult>;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!menuOpen) return;
    itemRef.current?.focus();
    const onDown = (event: MouseEvent | TouchEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await onArchive(leagueId);
      if (result.ok) setConfirmOpen(false);
      else setError(result.message || ARCHIVE_COPY.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="league-menu-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="league-menu-trigger"
        aria-label={archiveMenuLabel(leagueName)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {menuOpen ? (
        <div id={menuId} className="league-menu" role="menu" aria-label={archiveMenuLabel(leagueName)}>
          <button
            ref={itemRef}
            type="button"
            role="menuitem"
            className="league-menu-item"
            onClick={() => {
              setMenuOpen(false);
              setError("");
              setConfirmOpen(true);
            }}
          >
            <ArchiveGlyph />
            {ARCHIVE_COPY.menuItem}
          </button>
        </div>
      ) : null}
      <Sheet
        open={confirmOpen}
        onClose={() => {
          if (!busy) setConfirmOpen(false);
        }}
        title={archiveConfirmTitle(leagueName)}
        description={archiveConfirmBody(leagueId)}
        size="sm"
        testId="archive-confirm"
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" fullWidth disabled={busy} onClick={() => setConfirmOpen(false)}>
              {ARCHIVE_COPY.cancel}
            </Button>
            <Button variant="primary" fullWidth disabled={busy} onClick={confirm}>
              {ARCHIVE_COPY.confirm}
            </Button>
          </div>
        }
      >
        <div className="flex items-center gap-3">
          <LeagueCrest leagueId={leagueId} name={leagueName} size={40} />
          <span className="text-sm" style={{ color: "var(--color-text-muted)" }}>
            {leagueProviderName(leagueId)}
          </span>
        </div>
        <ul className="league-archive-list">
          <li>
            <CheckGlyph />
            <span>{ARCHIVE_COPY.hiddenBullet}</span>
          </li>
          <li>
            <CheckGlyph />
            <span>{ARCHIVE_COPY.alertsBullet}</span>
          </li>
        </ul>
        {error ? (
          <p role="alert" className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {error}
          </p>
        ) : null}
      </Sheet>
    </div>
  );
}

/** "Archived (N)": collapsed by default, one row per archived league with its crest and a Restore button. Hidden when N is 0. */
export function ArchivedLeaguesSection({
  leagues,
  busyLeagueId,
  onRestore,
  notice,
}: {
  leagues: ReadonlyArray<{ league_id: string; league_name: string }>;
  busyLeagueId?: string | null;
  onRestore: (leagueId: string) => void | Promise<void>;
  /** A restore that did not work; Restore stays on the row to try again. */
  notice?: string | null;
}) {
  if (!showArchivedSection(leagues.length)) return null;
  return (
    <CompactModule
      id="leagues.archived"
      title={archivedSectionTitle(leagues.length)}
      parts={leagues.map((league) => ({ key: league.league_id, text: league.league_name || league.league_id }))}
      icon="league" tone="muted" testId="archived-leagues">
      <div>
        {leagues.map((league) => (
          <div key={league.league_id} className="league-archived-row" data-testid="archived-league-row">
            <LeagueCrest leagueId={league.league_id} name={league.league_name} size={40} />
            <div className="min-w-0 flex-1">
              <div className="font-bold" style={{ fontSize: "var(--text-body-lg)" }}>
                {league.league_name}
              </div>
              <div className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                {leagueProviderName(league.league_id)}
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              aria-label={restoreButtonLabel(league.league_name)}
              disabled={busyLeagueId === league.league_id}
              onClick={() => void onRestore(league.league_id)}
            >
              {ARCHIVE_COPY.restore}
            </Button>
          </div>
        ))}
        {notice ? (
          <p role="alert" className="text-sm mt-2" style={{ color: "var(--color-text-secondary)" }}>
            {notice}
          </p>
        ) : null}
        <p className="text-sm mt-2" style={{ color: "var(--color-text-muted)" }}>
          {archivedFootnote(leagues.map((league) => league.league_id))}
        </p>
      </div>
    </CompactModule>
  );
}

function ArchiveGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="5" rx="1" />
      <path d="M5 9v10h14V9M10 13h4" />
    </svg>
  );
}

function CheckGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--color-accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", marginTop: 1 }}>
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}
