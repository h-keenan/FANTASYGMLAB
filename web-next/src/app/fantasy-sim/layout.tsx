import type { ReactNode } from "react";

import { pageMetadata } from "@/lib/pageMetadata";

export const metadata = pageMetadata("fantasy-sim", { signedInOnly: true });

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
