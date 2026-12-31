"use client";

import type { ReactNode } from "react";

import { CompactModule } from "@/components/ui/CompactModule";
import type { CompactTone } from "@/lib/compactModule";
import type { TabIconName } from "@/lib/tabIcons";
import type { Topic } from "@/lib/topicColors";

/**
 * The legacy collapsible card name, now a thin alias of the one shared expandable row (CompactModule: icon tile,
 * title, one-line summary, value chip, chevron; open state remembered per `id`). New code uses CompactModule directly.
 * Mobile twin: mobile/src/components/Collapsible.tsx.
 */
export function Collapsible({
  id,
  title,
  summary,
  icon,
  value,
  tone,
  topic,
  accent,
  defaultOpen = true,
  children,
  testId,
}: {
  /** Stable key for remembering the open state, e.g. "home.injuries". */
  id: string;
  title: string;
  /** The one-line status under the title. */
  summary?: ReactNode;
  icon?: TabIconName;
  /** The one value chip on the right. */
  value?: ReactNode;
  tone?: CompactTone;
  /** The page topic that colours the header glyph (see CompactModule). */
  topic?: Topic;
  accent?: string;
  defaultOpen?: boolean;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <CompactModule id={id} title={title} summary={summary} icon={icon} value={value} tone={tone} topic={topic} accent={accent} defaultOpen={defaultOpen} testId={testId}>
      {children}
    </CompactModule>
  );
}
