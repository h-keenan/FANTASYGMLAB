import type { ReactNode } from "react";

import { titleMetadata } from "@/lib/pageMetadata";

export const metadata = titleMetadata("Friends league invite");

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
