"use client";

import type { ComponentType, CSSProperties } from "react";

import { Money } from "@/components/Money";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Surface } from "@/components/ui/Surface";
import { teamBlockColor } from "@/lib/teamBlockColors";
import { hasTeamColor, teamColor } from "@/lib/teamColors";
import { wrappedShortName, type WrappedPlayer, type WrappedTone } from "@/lib/wrapped";
import { radarPath, radarPoint, radarShape, recapTrio, RECAP_COPY, type RecapAsset, type RecapDraftBody, type RecapPersonaBody, type RecapTradesBody, type RecapWaiverBody } from "@/lib/wrappedRecap";

import "./wrappedRecap.css";

const toneClass = (tone: WrappedTone) => `wrapped-tone-${tone}`;
const rise = (i: number): CSSProperties => ({ ["--i" as string]: i });

/** A round headshot on the player's team colour (a neutral surface when the team is unknown, and the shared avatar fallback when there is no photo). */
function TeamPhoto({ player, size }: { player: WrappedPlayer; size: number }) {
  return (
    <span className="recap-photo" style={{ background: teamBlockColor(player.team) ?? undefined }}>
      <PlayerAvatar playerId={player.headshot_id} name={player.name} position={player.pos} team={player.team} size={size} eager />
    </span>
  );
}

function barStyle(player: WrappedPlayer, fraction: number): CSSProperties {
  return { width: `${Math.round(fraction * 100)}%`, ...(hasTeamColor(player.team) ? { ["--recap-bar" as string]: teamColor(player.team) } : null) };
}

function Stats({ tiles }: { tiles: { value: string; label: string }[] }) {
  if (!tiles.length) return null;
  return (
    <div className="recap-pair" data-count={tiles.length}>
      {tiles.map((t, i) => (
        <Surface key={t.label} padding="md" className="wrapped-rise recap-stat" style={rise(i + 3)}>
          <span className="recap-stat-value"><Money>{t.value}</Money></span>
          <span className="recap-stat-label"><Money>{t.label}</Money></span>
        </Surface>
      ))}
    </div>
  );
}

function AssetLine({ asset }: { asset: RecapAsset }) {
  return (
    <li className="recap-line">
      {asset.player ? <TeamPhoto player={asset.player} size={36} /> : null}
      <div className="recap-line-main">
        <p className="recap-name">{asset.name}</p>
        {asset.meta ? <p className="recap-meta">{asset.meta}</p> : null}
      </div>
    </li>
  );
}

const MAX_ASSETS = 3;

function Side({ lead, assets }: { lead: string; assets: RecapAsset[] }) {
  if (!assets.length) return null;
  const shown = assets.slice(0, MAX_ASSETS);
  const more = assets.length - shown.length;
  return (
    <div className="flex flex-col gap-2">
      <p className="recap-lead">{lead}</p>
      <ul className="recap-list">
        {shown.map((a, i) => <AssetLine key={`${a.name}-${i}`} asset={a} />)}
      </ul>
      {more > 0 ? <p className="recap-meta">{`+ ${more} ${RECAP_COPY.moreSuffix}`}</p> : null}
    </div>
  );
}

export function RecapTradesSlide({ body, Counted }: { body: RecapTradesBody; Counted: ComponentType<{ value: string; className?: string }> }) {
  return (
    <div className="wrapped-slide recap-slide" data-testid="wrapped-recap-trades">
      {body.hero ? (
        <div className="recap-hero">
          {body.photo ? <TeamPhoto player={body.photo} size={104} /> : null}
          <Counted value={body.hero} className={`recap-big ${toneClass(body.heroTone)}`} />
          {body.caption ? <p className="recap-cap">{body.caption}</p> : null}
        </div>
      ) : null}
      {body.got.length || body.gave.length ? (
        <Surface padding="md" className="recap-panel wrapped-rise" style={rise(1)}>
          <Side lead={RECAP_COPY.got} assets={body.got} />
          <Side lead={RECAP_COPY.gave} assets={body.gave} />
        </Surface>
      ) : null}
      <Stats tiles={body.tiles} />
      {body.note ? <p className="wrapped-foot">{body.note}</p> : null}
    </div>
  );
}

export function RecapWaiverSlide({ body }: { body: RecapWaiverBody }) {
  const trio = recapTrio(body.photos);
  return (
    <div className="wrapped-slide recap-slide" data-testid="wrapped-recap-waiver">
      <div className="recap-trio">
        {trio.map((t, i) => <TeamPhoto key={`${t.player.id}-${i}`} player={t.player} size={t.big ? (trio.length === 1 ? 104 : 84) : 64} />)}
      </div>
      <Surface padding="md" className="recap-panel wrapped-rise" style={rise(1)}>
        <ul className="recap-list">
          {body.rows.map((r, i) => (
            <li key={`${r.player.id}-${i}`} className="recap-line">
              <TeamPhoto player={r.player} size={36} />
              <div className="recap-line-main">
                <p className="recap-name">{wrappedShortName(r.player.name)}</p>
                {r.meta ? <p className="recap-meta"><Money>{r.meta}</Money></p> : null}
                {r.fraction !== null ? <div className="recap-bar" aria-hidden><i style={barStyle(r.player, r.fraction)} /></div> : null}
              </div>
              <span className="recap-value">{r.value}</span>
            </li>
          ))}
        </ul>
      </Surface>
      <Stats tiles={body.tiles} />
      {body.gotAway ? <p className="wrapped-foot" style={{ textAlign: "left" }}>{body.gotAway}</p> : null}
    </div>
  );
}

export function RecapDraftSlide({ body }: { body: RecapDraftBody }) {
  return (
    <div className="wrapped-slide recap-slide" data-testid="wrapped-recap-draft">
      <div className="recap-hero">
        <TeamPhoto player={body.photo} size={104} />
        {body.hero ? <p className="recap-big"><Money>{body.hero}</Money></p> : null}
        {body.caption ? <p className="recap-cap">{body.caption}{body.grade ? <span className={`font-bold ${toneClass(body.gradeTone)}`}>{`, grade ${body.grade}`}</span> : null}</p> : null}
      </div>
      {body.rows.length ? (
        <Surface padding="md" className="recap-panel wrapped-rise" style={rise(1)}>
          <ul className="recap-list">
            {body.rows.map((r, i) => (
              <li key={`${r.player.id}-${i}`} className="recap-line">
                <TeamPhoto player={r.player} size={36} />
                <div className="recap-line-main">
                  <p className="recap-name">{wrappedShortName(r.player.name)}</p>
                  {r.meta ? <p className="recap-meta"><Money>{r.meta}</Money></p> : null}
                  {r.fraction !== null ? <div className="recap-bar" aria-hidden><i style={barStyle(r.player, r.fraction)} /></div> : null}
                </div>
                {r.grade ? <span className={`recap-grade ${toneClass(r.gradeTone)}`} aria-label={`Grade ${r.grade}`}>{r.grade}</span> : null}
              </li>
            ))}
          </ul>
        </Surface>
      ) : null}
      {body.foot ? <p className="wrapped-foot">{body.foot}</p> : null}
    </div>
  );
}

const RADAR = { size: 280, cx: 140, cy: 140, r: 92 };

export function RecapPersonaSlide({ body }: { body: RecapPersonaBody }) {
  const n = body.axes.length;
  const draw = n >= 3;
  const shape = draw ? radarShape(RADAR.cx, RADAR.cy, RADAR.r, body.axes.map((a) => a.value)) : [];
  const summary = body.axes.map((a) => `${a.label} ${Math.round(a.value * 100)}`).join(", ");
  return (
    <div className="wrapped-slide recap-slide" data-testid="wrapped-recap-persona">
      {draw ? (
        <svg className="recap-radar" viewBox={`0 0 ${RADAR.size} ${RADAR.size}`} role="img" aria-label={`${RECAP_COPY.radarLabel}: ${summary}`}>
          {[0.33, 0.66, 1].map((k) => (
            <path key={k} className="recap-radar-ring" d={radarPath(Array.from({ length: n }, (_, i) => radarPoint(RADAR.cx, RADAR.cy, RADAR.r * k, i, n)))} />
          ))}
          <path className="recap-radar-shape" d={radarPath(shape)} />
          {shape.map((p, i) => <circle key={body.axes[i].key} className="recap-radar-dot" cx={p.x} cy={p.y} r="4" />)}
          {body.axes.map((a, i) => {
            const p = radarPoint(RADAR.cx, RADAR.cy, RADAR.r + 20, i, n);
            const anchor = Math.abs(p.x - RADAR.cx) < 4 ? "middle" : p.x > RADAR.cx ? "start" : "end";
            return <text key={a.key} x={p.x + (anchor === "start" ? -4 : anchor === "end" ? 4 : 0)} y={p.y + 5} textAnchor={anchor}>{a.label}</text>;
          })}
        </svg>
      ) : null}
      {body.facts.length ? (
        <Surface padding="md" className="recap-panel wrapped-rise" style={rise(1)}>
          <ul className="recap-list">
            {body.facts.map((f, i) => (
              <li key={`${f.title}-${i}`}>
                <p className="recap-name">{f.title}</p>
                {f.sub ? <p className="recap-meta">{f.sub}</p> : null}
              </li>
            ))}
          </ul>
        </Surface>
      ) : null}
      {body.runnerUp ? <p className="wrapped-foot">{body.runnerUp}</p> : null}
      {body.note ? <p className="wrapped-foot">{body.note}</p> : null}
    </div>
  );
}
