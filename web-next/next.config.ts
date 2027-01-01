import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Do not advertise the framework in an X-Powered-By header.
  poweredByHeader: false,
  /* config options here */
  // Launch-readiness pass, 2026-10-18: the checked-in Caddyfile only sets
  // X-Content-Type-Options/Referrer-Policy on the Streamlit route block,
  // not confirmed for web-next, and that file's own header comment says
  // production's real Caddy config is generated server-side — not
  // something to edit blind. Setting a baseline here instead applies
  // regardless of what the reverse proxy does. The Content-Security-Policy
  // is per-request (it carries a nonce), so it is set in src/proxy.ts, in
  // report-only mode until the violation reports are clean.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  // Season Forecast used to live at /fantasy-sim/[leagueId], a name that belongs to the game (/gm-game). Old links, bookmarks and
  // server-made links go to the new address for good; the query string (?name=) is carried over by Next.
  async redirects() {
    return [{ source: "/fantasy-sim/:leagueId", destination: "/season-forecast/:leagueId", permanent: true }];
  },
  // This app is a fully client-auth-gated SPA (every route reads the
  // Supabase session at runtime) — Next 16's Cache Components/PPR default
  // wants routes to be statically prerenderable up to a Suspense boundary,
  // which doesn't fit a page whose entire content depends on "am I signed
  // in," so every route is plain dynamic rendering instead.
  // Player headshots (components/PlayerAvatar.tsx) go through the optimizer so a phone gets a few KB WebP instead of Sleeper's 23-110 KB
  // JPEG. Only the headshot path is allowed; a month of edge/disk cache since a player's photo rarely changes.
  images: {
    remotePatterns: [{ protocol: "https", hostname: "sleepercdn.com", pathname: "/content/nfl/players/**" }],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
