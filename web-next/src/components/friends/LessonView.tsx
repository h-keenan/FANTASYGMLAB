"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { Chip } from "@/components/ui/Chip";
import { ListRow, Surface } from "@/components/ui/kit";
import { ValueRing } from "@/components/ValueRing";
import { Tag } from "@/components/ui/Tag";
import { api } from "@/lib/api";
import { createLessonSaver, LESSON_SAVE_FAILED } from "@/lib/lessonProgress";
import {
  EXAMPLE_LABEL,
  TRY_IT_LABEL,
  lessonAnchor,
  lessonAnswer,
  lessonByKey,
  nextLessonKey,
  type Lesson,
  type LessonPlayer,
} from "@/lib/beginnerLessons";
import { useRouter } from "@/lib/useAppRouter";
import { useGoBack } from "@/lib/useBackTrail";
import { shellParent } from "@/lib/shellNav";
import { muted } from "./FriendParts";

const isLessonPath = (path: string) => path.startsWith("/learn/");

function PlayerLine({ p, last }: { p: LessonPlayer; last?: boolean }) {
  const sub = [p.pos, p.team, p.note].filter(Boolean).join(" · ");
  return (
    <ListRow
      avatar={<PlayerAvatarSlot player={{ id: p.id, name: p.name, position: p.pos, team: p.team }} nonInteractive="Lesson example, a made up lineup" />}
      title={p.name}
      subtitle={sub}
      value={p.value}
      trailing={p.tag ? <Tag label={p.tag} tone={p.tag === "Free" ? "positive" : "neutral"} /> : undefined}
      divider={!last}
    />
  );
}

function Example({ lesson }: { lesson: Lesson }) {
  const ex = lesson.example;
  return (
    <section className="flex flex-col gap-2" aria-label={ex.heading}>
      <div className="flex items-center gap-2">
        <h2 className="text-base font-bold">{ex.heading}</h2>
        {ex.heading !== EXAMPLE_LABEL ? <Tag label={EXAMPLE_LABEL} tone="neutral" /> : null}
      </div>
      {ex.scoreboard ? (
        <Surface>
          <div className="flex flex-col gap-3" role="group" aria-label={`${ex.scoreboard.week}. You ${ex.scoreboard.you.score}, ${ex.scoreboard.them.name} ${ex.scoreboard.them.score}. ${ex.scoreboard.chance} to win.`}>
            <div className="flex items-center gap-2 text-sm" style={muted}>{ex.scoreboard.week}<Tag label={EXAMPLE_LABEL} tone="neutral" /></div>
            <div className="flex items-end justify-between gap-3">
              <div className="flex flex-col"><span className="text-sm" style={muted}>{ex.scoreboard.you.name}</span><span className="text-3xl font-extrabold tabular-nums" style={{ color: "var(--color-success)" }}>{ex.scoreboard.you.score}</span></div>
              <ValueRing percent={parseInt(ex.scoreboard.chance, 10) || 0} tone="high" display={ex.scoreboard.chance} ariaLabel={`${ex.scoreboard.chance} chance to win`} size="md" />
              <div className="flex flex-col items-end"><span className="text-sm" style={muted}>{ex.scoreboard.them.name}</span><span className="text-3xl font-extrabold tabular-nums">{ex.scoreboard.them.score}</span></div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: "var(--color-border)" }} aria-hidden="true">
              <span className="block h-full rounded-full" style={{ width: `${Math.round((parseFloat(ex.scoreboard.you.score) / (parseFloat(ex.scoreboard.you.score) + parseFloat(ex.scoreboard.them.score) || 1)) * 100)}%`, background: "var(--color-success)" }} />
            </div>
          </div>
        </Surface>
      ) : null}
      {ex.groups?.map((g) => (
        <div key={g.label} className="flex flex-col gap-1">
          <span className="text-sm font-semibold" style={muted}>{g.label}</span>
          <Surface padding="none">{g.players.map((p, i) => <PlayerLine key={p.name} p={p} last={i === g.players.length - 1} />)}</Surface>
        </div>
      ))}
      {ex.players ? <Surface padding="none">{ex.players.map((p, i) => <PlayerLine key={p.name} p={p} last={i === ex.players!.length - 1 && !ex.facts} />)}</Surface> : null}
      {ex.facts ? (
        <Surface>
          <dl className="flex flex-col gap-2">
            {ex.facts.map((f) => (
              <div key={f.label} className="flex items-center justify-between gap-3 text-sm">
                <dt style={f.strong ? { color: "var(--color-success)", fontWeight: 700 } : muted}>{f.label}</dt>
                <dd className="font-bold tabular-nums" style={f.strong ? { color: "var(--color-success)" } : undefined}>{f.value}</dd>
              </div>
            ))}
          </dl>
        </Surface>
      ) : null}
      {ex.fairness ? (
        <Surface>
          <div className="flex flex-col gap-2" role="img" aria-label={`Fairness: ${ex.fairness.label}`}>
            <div className="flex items-center justify-between text-sm"><span className="font-semibold">Fairness</span><span className="font-semibold" style={{ color: "var(--color-success)" }}>{ex.fairness.label}</span></div>
            <div className="relative h-2 rounded-full" style={{ background: "linear-gradient(90deg, var(--color-warning), var(--color-warning), var(--color-success))", opacity: 0.9 }}>
              <span className="absolute top-1/2 h-4 w-1 -translate-y-1/2 rounded" style={{ left: `${ex.fairness.at * 100}%`, background: "var(--color-text-primary)", boxShadow: "0 0 0 2px var(--color-bg)" }} />
            </div>
            <div className="flex justify-between text-caption" style={muted}><span>{ex.fairness.left}</span><span>{ex.fairness.middle}</span><span>{ex.fairness.right}</span></div>
          </div>
        </Surface>
      ) : null}
      {ex.footnote ? <p className="text-sm" style={muted}>{ex.footnote}</p> : null}
    </section>
  );
}

/** One lesson, any of the five: reads its data block from lib/beginnerLessons.ts. Mobile twin: mobile/src/components/friends/LessonView.tsx. */
export function LessonView({ lessonKey, leagueCode }: { lessonKey: string; leagueCode?: string | null }) {
  const router = useRouter();
  const leave = useGoBack((leagueCode ? shellParent("/learn/x", { leagueId: null, leagueName: "", simCode: leagueCode })?.href : null) ?? "/leagues", isLessonPath);
  const lesson = lessonByKey(lessonKey);
  const [picked, setPicked] = useState<string | null>(null);
  // Said when the answer could not be saved: the lesson itself still works, but the person should know it will not show as done.
  const [saveFailed, setSaveFailed] = useState(false);
  // One saver per lesson: the first pick saves, a failed save is tried again on the next pick.
  const saver = useMemo(() => createLessonSaver(() => api.putLearnProgress(lessonKey), setSaveFailed), [lessonKey]);
  if (!lesson) {
    return (
      <main className="page-shell">
        <EmptyState title="Lesson not found" subtitle="Pick a lesson from your league." centered />
      </main>
    );
  }
  const answer = picked ? lessonAnswer(lesson, picked) : null;
  const next = nextLessonKey(lesson.key);
  const query = leagueCode ? `?league=${encodeURIComponent(leagueCode)}` : "";

  const choose = (key: string) => {
    saver.onPick();
    setPicked(key);
  };
  const advance = () => {
    if (next) router.push(`/learn/${next}${query}`);
    // The last lesson leaves the flow: back to the page the lessons were opened from (the same Back as the header), else the lesson's parent.
    else leave();
  };

  return (
    <main className="page-shell flex flex-col gap-4">
      <p className="text-sm font-semibold" style={muted}>{lessonAnchor(lesson.key)}</p>
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-extrabold">{lesson.title}</h1>
        <p className="text-sm" style={muted}>{lesson.intro}</p>
      </div>
      <Example lesson={lesson} />
      <section className="flex flex-col gap-2" aria-label={TRY_IT_LABEL}>
        <h2 className="text-base font-bold">{TRY_IT_LABEL}</h2>
        <Surface>
          <div className="flex flex-col gap-3">
            <p className="text-sm font-semibold" id="lesson-question">{lesson.tryIt.question}</p>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="lesson-question">
              {lesson.tryIt.choices.map((c) => (
                <Chip key={c.key} selected={picked === c.key} onPress={() => choose(c.key)}>{c.label}</Chip>
              ))}
            </div>
            {answer ? (
              <p role="status" className="text-sm" style={answer.correct ? { color: "var(--color-success)" } : muted}>{answer.feedback}</p>
            ) : lesson.tryIt.hint ? (
              <p className="text-sm" style={muted}>{lesson.tryIt.hint}</p>
            ) : null}
            {saveFailed ? (
              <p role="status" className="text-sm" style={muted}>{LESSON_SAVE_FAILED}</p>
            ) : null}
          </div>
        </Surface>
      </section>
      <Button fullWidth onClick={advance}>{lesson.next}</Button>
    </main>
  );
}
