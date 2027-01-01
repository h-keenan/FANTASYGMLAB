import type { ReactNode } from "react";

import { titleMetadata } from "@/lib/pageMetadata";

export const metadata = titleMetadata("Guess the Player leaderboard");

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
