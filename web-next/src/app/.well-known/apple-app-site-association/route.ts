import { APPLE_APP_SITE_ASSOCIATION } from "@/lib/appLinks";

export const dynamic = "force-static";

export function GET() {
  return Response.json(APPLE_APP_SITE_ASSOCIATION);
}
