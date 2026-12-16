import { SupportPageView, supportMetadata } from "@/components/SupportPageView";

export const metadata = supportMetadata("/support", "Support");

export default function SupportPage() {
  return <SupportPageView heading="Support" />;
}
