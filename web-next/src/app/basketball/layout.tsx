import type { Metadata } from "next";
import type { ReactNode } from "react";

import { BRAND_NAME } from "@/lib/brand";

export const metadata: Metadata = { title: `My week · ${BRAND_NAME}` };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
