import type { ReactNode } from "react";

import { titleMetadata } from "@/lib/pageMetadata";

export const metadata = titleMetadata("Player profile");

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
