// Import-free on purpose: scripts/generate_og_image.mjs reads it with plain Node to draw the link preview card.
/** The one example trade under "Is this trade fair?". Made-up players; the card says it is an example. */
export const LANDING_TRADE = {
  title: "Is this trade fair?",
  verdict: "You win this one. You get younger, and a pick on top.",
  get: [
    { key: "reyes", name: "J. Reyes", team: "MIA", detail: "WR, MIA, age 24" },
    { key: "pick", name: "2028 2nd-round pick", pick: "2nd" },
  ],
  send: [{ key: "brooks", name: "T. Brooks", team: "BUF", detail: "WR, BUF, age 29" }],
} as const;
