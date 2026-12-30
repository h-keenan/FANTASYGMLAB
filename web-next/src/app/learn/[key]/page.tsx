"use client";

import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { LessonView } from "@/components/friends/LessonView";
import { friendNormalizeCode } from "@/lib/friendLeagues";

function LessonRoute() {
  const params = useParams<{ key: string }>();
  const league = useSearchParams().get("league");
  return <LessonView lessonKey={decodeURIComponent(params.key)} leagueCode={league ? friendNormalizeCode(league) : null} />;
}

export default function LearnLessonPage() {
  return (
    <Suspense fallback={null}>
      <LessonRoute />
    </Suspense>
  );
}
