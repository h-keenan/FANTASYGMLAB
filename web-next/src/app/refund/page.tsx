import { LegalPageView, legalMetadata } from "@/components/LegalPageView";

// Public alias of /legal/refund: same content, readable signed out.
export const metadata = legalMetadata("refund", "/refund");

export default function Page() {
  return <LegalPageView pageKey="refund" />;
}
