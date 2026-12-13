import { NextResponse } from "next/server";

import { fetchPublicRatingHistory } from "@/lib/seo/publicValues";

// Lazy sparkline for the public rankings page: one player's stored daily rating history, fetched only when a row is
// expanded (never per row on load). Read-only, anonymous; real stored days or an honest empty answer.
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return NextResponse.json({ error: "bad player id" }, { status: 400 });
  const history = await fetchPublicRatingHistory(id, 90);
  return NextResponse.json(history ?? { status: "unavailable", points: [], first_date: null, current_rating: null }, {
    headers: { "Cache-Control": "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400" },
  });
}
