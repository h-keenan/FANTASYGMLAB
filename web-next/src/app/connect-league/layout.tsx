import type { ReactNode } from "react";

import { titleMetadata } from "@/lib/pageMetadata";

export const metadata = titleMetadata("Connect a league");

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
