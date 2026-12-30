import { ANDROID_ASSET_LINKS } from "@/lib/appLinks";

export const dynamic = "force-static";

export function GET() {
  return Response.json(ANDROID_ASSET_LINKS);
}
