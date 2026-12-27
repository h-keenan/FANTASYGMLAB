"use client";

import Link from "next/link";
import { useState } from "react";

import { SkeletonRows } from "@/components/desk/DeskParts";
import { useAuth } from "@/context/AuthContext";
import { editableSections, moveActions, moveSection, moveSectionTo, toggleSection } from "@/lib/deskSections";
import { useDesk } from "@/lib/useDesk";

import "./desk.css";

/**
 * Edit the Desk: one screen of switches and order. Drag a row by its handle, or use Move up / Move down (always there, so a drag
 * is never the only way). Every change is saved on this device at once and to
 * the account; the newest change wins between phone and web. "Reset to default" puts it all back. Sections we have no real
 * source for are not listed.
 */
export function DeskEditPage() {
  const { session, loading } = useAuth();
  const desk = useDesk();
  const [dragId, setDragId] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  if (loading || !session) return <SkeletonRows />;

  const sections = editableSections(desk.layout);
  const say = (text: string) => setStatus(text);

  return (
    <main className="desk" data-testid="desk-edit" aria-labelledby="desk-edit-title">
      <header className="desk-head">
        <div>
          <h1 id="desk-edit-title" className="desk-title">
            Edit your Desk
          </h1>
          <p className="desk-summary">Turn things on or off, and move them into order.</p>
        </div>
        <Link href="/desk" className="desk-edit">
          Done
        </Link>
      </header>

      <div className="desk-list" role="list">
        {sections.map((s) => {
          const actions = moveActions(desk.layout, s.id);
          return (
            <div
              key={s.id}
              role="listitem"
              className="desk-row"
              data-testid={`desk-edit-row-${s.id}`}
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
                if (dragId && dragId !== s.id) desk.saveLayout(moveSectionTo(desk.layout, dragId, s.id, Date.now()));
                setDragId(null);
              }}
              onDragEnd={() => setDragId(null)}
            >
              <label className="desk-row-main" style={{ flexDirection: "row", alignItems: "center", gap: "0.75rem" }}>
                <span className="desk-row-title" style={{ flex: "1 1 auto" }}>
                  {s.title}
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  className="desk-switch"
                  checked={s.on}
                  aria-label={s.title}
                  onChange={(e) => {
                    desk.saveLayout(toggleSection(desk.layout, s.id, e.target.checked, Date.now()));
                    say(`${s.title} ${e.target.checked ? "on" : "off"}`);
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
                      desk.saveLayout(moveSection(desk.layout, s.id, a.delta, Date.now()));
                      say(`${s.title} moved ${a.key}`);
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

      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>
      <div>
        <button
          type="button"
          className="desk-retry"
          onClick={() => {
            desk.saveLayout("reset");
            say("Desk reset to default");
          }}
        >
          Reset to default
        </button>
      </div>
    </main>
  );
}
