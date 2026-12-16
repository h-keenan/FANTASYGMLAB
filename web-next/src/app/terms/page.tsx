import { LegalPageView, legalMetadata } from "@/components/LegalPageView";

// Public alias of /legal/terms: same content, readable signed out.
export const metadata = legalMetadata("terms", "/terms");

export default function Page() {
  return <LegalPageView pageKey="terms" />;
}
