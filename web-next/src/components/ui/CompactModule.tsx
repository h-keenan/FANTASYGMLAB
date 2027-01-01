"use client";

import { useId, useState, useSyncExternalStore, type ReactNode } from "react";

import { AccentCard } from "@/components/AccentCard";
import { Sheet } from "@/components/ui/Sheet";
import { compactAriaLabel, compactParts, moduleIconFor, type CompactPart, type CompactTone } from "@/lib/compactModule";
import { EXPAND_ROW_MIN_HEIGHT, EXPAND_TONE_COLOR, ExpandHeaderFace, ExpandPanel } from "@/components/ui/ExpandHeader";
import type { TabIconName } from "@/lib/tabIcons";
import type { Topic } from "@/lib/topicColors";
import { simOpenKey, simParseOpen } from "@/lib/simLayout";
import { ModuleErrorBoundary } from "@/components/ModuleErrorBoundary";
import { Money } from "@/components/Money";
import { SkeletonModule, SkeletonRegion } from "@/components/Skeleton";
import { Collapse } from "@/components/ui/Presence";

const OPEN_EVENT = "fgl:sim-open-change";

const TONE_COLOR = EXPAND_TONE_COLOR;

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * THE compact module (docs/ui-patterns.md, "CompactModule"). One card for every dense block on every page, so a
 * page is a short stack of these instead of a wall of cards. Collapsed it is NOT an empty header: line 1 is the
 * title, line 2 (at most two lines) is a dense summary of the key numbers and status (`parts`), and an optional one
 * trailing `action` (a button such as "Draft Gibbs") works without expanding. Tapping the header expands the body
 * inline (default) or into a shared `Sheet` (`expandIn="sheet"`, for long bodies). The open state is remembered per
 * `id` unless `persist` is false. Mobile twin: mobile/src/components/CompactModule.tsx; logic: lib/compactModule.ts.
 */
export function CompactModule({
  id,
  title,
  label,
  parts,
  summary,
  tone,
  topic,
  icon,
  iconNode,
  value,
  valueTone,
  accent,
  action,
  defaultOpen = false,
  persist = true,
  expandIn = "inline",
  children,
  testId,
  glow = false,
  preview,
  loading = false,
  summaryWhenCollapsed = false,
  wrapSummary = true,
  wrapTitle = true,
}: {
  /** Stable key for remembering the open state, e.g. "draft.clock". */
  id: string;
  title: ReactNode;
  /** Plain-text name for screen readers and the sheet heading; defaults to `title` when it is a string. */
  label?: string;
  /** The collapsed summary: key numbers and status, in order. Empty parts are dropped; capped at six. */
  parts?: ReadonlyArray<CompactPart | null | undefined | false | "">;
  /** Legacy right-aligned node (used when there are no `parts`). Prefer `parts`. */
  summary?: ReactNode;
  tone?: CompactTone;
  /** The page topic (lib/topicColors.ts) that colours the header glyph; a `tone` (a state) wins over it. */
  topic?: Topic;
  /** The tile icon (a tab-registry name). Defaults from the module id / title keywords. */
  icon?: TabIconName;
  /** A custom glyph drawn inside the tile instead of `icon` (the Fantasy Sim set). */
  iconNode?: ReactNode;
  /** The ONE value chip on the right ("TE -13.7", "42%", "3/9"). */
  value?: ReactNode;
  valueTone?: CompactTone;
  /** CSS colour expression; defaults from `tone`. */
  accent?: string;
  /** One trailing primary action, usable while collapsed. */
  action?: ReactNode;
  defaultOpen?: boolean;
  persist?: boolean;
  expandIn?: "inline" | "sheet";
  children?: ReactNode;
  testId?: string;
  glow?: boolean;
  /** Always-visible line under the header (collapsed AND expanded): the pinned draft bar's best-available player. Interactive content is fine, it sits outside the toggle button. */
  preview?: ReactNode;
  /** The data behind it is still loading: draws the module's own silhouette (SkeletonModule) instead of a placeholder line, so the page does not jump when it lands. */
  loading?: boolean;
  /** Show the summary line only while collapsed (its text repeats inside the body, e.g. a feed's newest headline). */
  summaryWhenCollapsed?: boolean;
  /** The summary wraps (default): it names teams, players and figures, so it is never cut off with an ellipsis. */
  wrapSummary?: boolean;
  /** The title wraps (default), never an ellipsis. */
  wrapTitle?: boolean;
}) {
  const key = simOpenKey(id);
  const bodyId = useId();
  const stored = useSyncExternalStore(
    (notify) => {
      window.addEventListener("storage", notify);
      window.addEventListener(OPEN_EVENT, notify);
      return () => {
        window.removeEventListener("storage", notify);
        window.removeEventListener(OPEN_EVENT, notify);
      };
    },
    () => (persist ? readStored(key) : null),
    () => null,
  );
  const [override, setOverride] = useState<boolean | null>(null);
  // Skeleton -> content: once this module has been behind its skeleton, the loaded card fades in (opacity only, .content-reveal).
  const [sawLoading, setSawLoading] = useState(loading);
  if (loading && !sawLoading) setSawLoading(true);
  const open = override ?? simParseOpen(stored, defaultOpen);
  const shown = compactParts(summaryWhenCollapsed && open ? [] : (parts ?? []));
  const name = label ?? (typeof title === "string" ? title : "Details");
  const hasBody = children != null && children !== false;
  /** The chip's value as plain text, so it is part of the button's accessible name. */
  const valueText = typeof value === "string" || typeof value === "number" ? String(value) : "";

  function toggle() {
    const next = !open;
    setOverride(next);
    if (!persist || expandIn === "sheet") return;
    try {
      window.localStorage.setItem(key, next ? "1" : "0");
      window.dispatchEvent(new Event(OPEN_EVENT));
    } catch {
      /* storage blocked: the override keeps this session consistent */
    }
  }

  if (loading) {
    return (
      <SkeletonRegion label={name} className="min-w-0">
        <SkeletonModule lines={preview ? 2 : 1} />
      </SkeletonRegion>
    );
  }

  return (
    <AccentCard accent={accent ?? TONE_COLOR[tone ?? "accent"]} as="section" compact glow={glow} className={sawLoading ? "min-w-0 content-reveal" : "min-w-0"} data-testid={testId}>
      <div className="flex items-center gap-2" data-press={hasBody ? "card" : undefined}>
        <button
          type="button"
          aria-expanded={hasBody ? open : undefined}
          aria-controls={hasBody && expandIn === "inline" ? bodyId : undefined}
          aria-label={compactAriaLabel(name, valueText ? [...shown, { key: "value", text: valueText }] : shown, open)}
          onClick={hasBody ? toggle : undefined}
          disabled={!hasBody}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          style={{ minHeight: EXPAND_ROW_MIN_HEIGHT }}
        >
          <ExpandHeaderFace
            icon={icon ?? (moduleIconFor(id, typeof title === "string" ? title : name) as TabIconName)}
            iconNode={iconNode}
            tone={tone}
            topic={topic}
            title={title}
            value={value}
            valueTone={valueTone}
            open={open && expandIn === "inline"}
            showChevron={hasBody}
            wrapSummary={wrapSummary}
            wrapTitle={wrapTitle}
            summary={
              shown.length > 0
                ? shown.map((part, i) => (
                    <span key={part.key}>
                      {i > 0 ? <span>{" · "}</span> : null}
                      <span style={part.tone ? { color: TONE_COLOR[part.tone], fontWeight: part.strong ? 700 : undefined } : part.strong ? { fontWeight: 700 } : undefined}><Money>{part.text}</Money></span>
                    </span>
                  ))
                : shown.length === 0 && summary
                  ? summary
                  : null
            }
          />
        </button>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {preview ? <div data-testid="compact-preview">{preview}</div> : null}
      {expandIn === "inline" ? (
        <Collapse open={open} id={bodyId} className="pt-1">
          <ExpandPanel tone={tone ?? "accent"}><ModuleErrorBoundary name={name}>{children}</ModuleErrorBoundary></ExpandPanel>
        </Collapse>
      ) : (
        <Sheet open={open} onClose={() => setOverride(false)} title={name}>
          <ModuleErrorBoundary name={name}>{children}</ModuleErrorBoundary>
        </Sheet>
      )}
    </AccentCard>
  );
}
