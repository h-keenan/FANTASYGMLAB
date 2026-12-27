"use client";

import type { DeskPanel } from "@/lib/deskPanels";

import { DeskWindow } from "./DeskWindow";

/** One home panel: title, one big fact, one short line. A single button for screen readers, all three read together. */
export function DeskPanelCard({ panel, onOpen }: { panel: DeskPanel; onOpen: (panel: DeskPanel, trigger: HTMLElement) => void }) {
  return (
    <DeskWindow className="desk-panel-window" testId={`desk-panel-${panel.id}`}>
      <button
        type="button"
        className="desk-panel"
        aria-haspopup="dialog"
        aria-label={`${panel.title}, ${panel.fact} ${panel.line}`}
        data-panel={panel.id}
        onClick={(e) => onOpen(panel, e.currentTarget)}
      >
        <span className="desk-panel-title" aria-hidden="true">
          {panel.title}
        </span>
        <span className="desk-panel-fact" aria-hidden="true">
          {panel.fact}
        </span>
        <span className="desk-panel-line" aria-hidden="true">
          {panel.line}
        </span>
      </button>
    </DeskWindow>
  );
}
