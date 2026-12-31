import { SupportPageView, supportMetadata } from "@/components/SupportPageView";

// The page the iPhone app opens: /support without the Pricing link. Search engines are pointed at /support.
export const metadata = { ...supportMetadata("/support", "Support"), robots: { index: false, follow: true } };

export default function SupportInAppPage() {
  return <SupportPageView heading="Support" inApp />;
}
