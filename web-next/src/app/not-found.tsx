import { ButtonLink } from "@/components/Button";
import { StatusPage } from "@/components/StatusPage";

/** A link that leads nowhere: the shared status layout (components/StatusPage.tsx), the code, one line and the way home. */
export default function NotFound() {
  return (
    <StatusPage code="404" title="This page doesn't exist" body="The link may be old or mistyped.">
      <ButtonLink href="/">Go to the home page</ButtonLink>
    </StatusPage>
  );
}
