import { SupportPageView, supportMetadata } from "@/components/SupportPageView";

// Same page as /support (canonical points there).
export const metadata = supportMetadata("/contact", "Contact");

export default function ContactPage() {
  return <SupportPageView heading="Contact us" />;
}
