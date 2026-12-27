"use client";

import Link from "next/link";
import { useState } from "react";

import { DeskModeSetting } from "@/components/desk/DeskModeSetting";
import { SkeletonRows } from "@/components/desk/DeskParts";
import { useAuth } from "@/context/AuthContext";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { isBeginnerMode } from "@/lib/desk";
import { deskSectionTitle, editableSections, moveActions, moveSection, moveSectionTo, toggleSection } from "@/lib/deskSections";
import { useDesk } from "@/lib/useDesk";

import { DeskWindow } from "./DeskWindow";
import "./desk.css";

/**
 * Desk settings: the one place for the Desk's own options. Mode, which panels show and their order, and Reset to default.
 * Order is set here with Move up / Move down (always there) or by dragging a row on a pointer device; the home screen itself
 * has nothing to drag. Every change is kept on this device at once and saved to the account; the newest change wins between
 * phone and web. Only options that do something are listed: background and motion options join this page when they exist.
 */
export function DeskSettingsPage() {
  const { session, loading } = useAuth();
  const { level } = useExperienceLevel();
  const desk = useDesk();
  const [dragId, setDragId] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  if (loading || !session) return <SkeletonRows />;

  const mode = isBeginnerMode(level) ? "beginner" : "advanced";
  const sections = editableSections(desk.layout, mode);

  return (
    <main className="desk" data-testid="desk-settings" aria-labelledby="desk-settings-title">
      <header className="desk-head">
        <div>
          <h1 id="desk-settings-title" className="desk-title">
            Desk settings
          </h1>
        </div>
        <Link href="/desk" className="desk-edit">
          Done
        </Link>
      </header>

      <section aria-label="Mode">
        <DeskWindow className="desk-settings-card">
          <DeskModeSetting />
        </DeskWindow>
      </section>

      <section aria-labelledby="desk-panels-title">
        <h2 id="desk-panels-title" className="desk-section-title">
          What shows on your Desk
        </h2>
        <div className="desk-list" role="list">
          {sections.map((s) => {
            const title = deskSectionTitle(s, mode);
            const actions = moveActions(desk.layout, s.id, mode);
            return (
              <div
                key={s.id}
                role="listitem"
                className="desk-row"
                data-testid={`desk-settings-row-${s.id}`}
                data-dragging={dragId === s.id ? "" : undefined}
                draggable
                onDragStart={(e) => {
                  setDragId(s.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => {
                  if (dragId) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragId && dragId !== s.id) desk.saveLayout(moveSectionTo(desk.layout, dragId, s.id, Date.now(), mode));
                  setDragId(null);
                }}
                onDragEnd={() => setDragId(null)}
              >
                <label className="desk-row-main" style={{ flexDirection: "row", alignItems: "center", gap: "0.75rem" }}>
                  <span className="desk-row-title" style={{ flex: "1 1 auto" }}>
                    {title}
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="desk-switch"
                    checked={s.on}
                    aria-label={title}
                    onChange={(e) => {
                      desk.saveLayout(toggleSection(desk.layout, s.id, e.target.checked, Date.now()));
                      setStatus(`${title} ${e.target.checked ? "on" : "off"}`);
                    }}
                  />
                </label>
                <span className="desk-move">
                  {actions.map((a) => (
                    <button
                      key={a.key}
                      type="button"
                      aria-label={a.label}
                      onClick={() => {
                        desk.saveLayout(moveSection(desk.layout, s.id, a.delta, Date.now(), mode));
                        setStatus(`${title} moved ${a.key}`);
                      }}
                    >
                      {a.key === "up" ? "Up" : "Down"}
                    </button>
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>
      <div>
        <button
          type="button"
          className="desk-retry"
          onClick={() => {
            desk.saveLayout("reset");
            setStatus("Desk reset to default");
          }}
        >
          Reset to default
        </button>
      </div>
    </main>
  );
}
