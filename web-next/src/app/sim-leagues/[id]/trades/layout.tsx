import type { ReactNode } from "react";

import { titleMetadata } from "@/lib/pageMetadata";

export const metadata = titleMetadata("League trades");

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
