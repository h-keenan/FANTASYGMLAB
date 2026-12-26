/**
 * Basketball week recap share card: the week's points and average pick, the best six settled picks (initials, no photos)
 * and the one lesson. Satori only, on the shared ShareFrame like the other cards. Model: lib/basketballRecap.ts
 * (the app draws the same model with react-native).
 */

import { BB_RECAP_COPY, type BbRecap } from "@/lib/basketballRecap";
import { shortPlayerName } from "@/lib/playerNameDisplay";
import { SHARE_DOMAIN } from "@/lib/shareLinks";

import { ShareAvatar, ShareFrame, ShareQr, eyebrowStyle, glassStyle, initials, type ShareBrandAssets } from "./frame";
import { SHARE_TOKEN_HEX as T, positionHex, withAlpha } from "./tokens";

/** Rows drawn on the card; the rest are summed into "and N more". */
export const BB_RECAP_CARD_ROWS = 6;

export function BasketballRecapShareCard({ recap, brand, width, height }: { recap: BbRecap; brand: ShareBrandAssets; width: number; height: number }) {
  const shown = recap.rows.slice(0, BB_RECAP_CARD_ROWS);
  const more = recap.rows.length - shown.length;
  const gold = T["--color-action"];
  return (
    <ShareFrame brand={brand} kind={BB_RECAP_COPY.shareKind} width={width} height={height} footer={false}>
      <div style={{ ...glassStyle(), flexDirection: "column", gap: 8, padding: "28px 40px", border: `2px solid ${withAlpha(T["--color-accent"], 0.5)}` }}>
        <div style={{ ...eyebrowStyle(T["--color-text-muted"], 20), letterSpacing: "0.14em" }}>{recap.weekLabel || BB_RECAP_COPY.yourWeek}</div>
        <div style={{ display: "flex", flexDirection: "row", alignItems: "flex-end", gap: 18 }}>
          <div style={{ display: "flex", fontSize: 120, fontWeight: 900, lineHeight: 1 }}>{recap.total}</div>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: T["--color-text-secondary"], paddingBottom: 14 }}>{recap.countLabel}</div>
        </div>
        <div style={{ display: "flex", fontSize: 28, fontWeight: 600, color: T["--color-text-secondary"] }}>{recap.average}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {shown.map((row) => {
          const ring = positionHex(row.pos);
          return (
            <div key={row.playerId} style={{ ...glassStyle(), flexDirection: "row", alignItems: "center", gap: 20, padding: "14px 28px 14px 20px", border: `2px solid ${row.best ? withAlpha(gold, 0.7) : T["--color-border"]}` }}>
              <ShareAvatar src={null} size={76} fallbackText={initials(row.name)} />
              <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 4 }}>
                <div style={{ display: "block", fontSize: 34, fontWeight: 800, lineHeight: 1.1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{shortPlayerName(row.name)}</div>
                <div style={{ display: "flex", flexDirection: "row", gap: 10, fontSize: 22, fontWeight: 700, color: T["--color-text-muted"] }}>
                  {row.pos ? <div style={{ display: "flex", color: ring ?? T["--color-text-muted"], fontWeight: 800 }}>{row.pos}</div> : null}
                  {row.game ? <div style={{ display: "flex" }}>{row.game}</div> : null}
                </div>
              </div>
              {row.best || row.repicked ? (
                <div style={{ display: "flex", padding: "5px 16px", borderRadius: 999, border: `2px solid ${row.best ? gold : T["--color-border-strong"]}`, fontSize: 22, fontWeight: 800, color: row.best ? gold : T["--color-text-secondary"] }}>
                  {row.best ? BB_RECAP_COPY.bestPick : BB_RECAP_COPY.repicked}
                </div>
              ) : null}
              <div style={{ display: "flex", flexShrink: 0, fontSize: 42, fontWeight: 900 }}>{row.pointsText}</div>
            </div>
          );
        })}
        {more > 0 ? <div style={{ display: "flex", fontSize: 24, fontWeight: 700, color: T["--color-text-muted"], paddingLeft: 12 }}>{`and ${more} more`}</div> : null}
      </div>
      {recap.lesson ? (
        <div style={{ ...glassStyle(), flexDirection: "column", gap: 8, padding: "22px 32px" }}>
          <div style={{ ...eyebrowStyle(T["--color-accent"], 20), letterSpacing: "0.14em" }}>{BB_RECAP_COPY.lessonTitle}</div>
          <div style={{ display: "block", fontSize: 28, fontWeight: 600, lineHeight: 1.3 }}>{recap.lesson}</div>
        </div>
      ) : null}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", fontSize: 28, fontWeight: 800 }}>{SHARE_DOMAIN}</div>
          <div style={{ display: "flex", fontSize: 20, fontWeight: 500, color: T["--color-text-muted"] }}>{BB_RECAP_COPY.shareFooter}</div>
        </div>
        <ShareQr brand={brand} size={84} />
      </div>
    </ShareFrame>
  );
}
