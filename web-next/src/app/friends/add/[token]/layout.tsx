import type { ReactNode } from "react";

import { titleMetadata } from "@/lib/pageMetadata";

export const metadata = titleMetadata("Add a friend");

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
