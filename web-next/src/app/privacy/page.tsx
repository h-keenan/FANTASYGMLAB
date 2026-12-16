import { LegalPageView, legalMetadata } from "@/components/LegalPageView";

// Public alias of /legal/privacy: same content, readable signed out.
export const metadata = legalMetadata("privacy", "/privacy");

export default function Page() {
  return <LegalPageView pageKey="privacy" />;
}
