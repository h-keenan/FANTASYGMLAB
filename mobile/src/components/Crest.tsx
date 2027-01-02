import React, { useId, useMemo } from 'react';
import Svg, { ClipPath, Defs, Path, Text as SvgText } from 'react-native-svg';

import { crestArt, crestLabel, type CrestKind } from '../lib/simCrest';

/**
 * The one crest: a team is a shield, a league a rounded square, a person a circle, each one solid colour from the shared palette with
 * white initials (lib/simCrest.ts). `seed` picks the colour (defaults to `name`); a team with a fixed `seat` in its league (Sleeper roster_id, Sim team id) takes colour and mark from the seat instead, so no two teams in a league match; `label` makes it its own image for screen readers,
 * otherwise it is decorative because the name is printed beside it. Twin of web-next's components/Crest.tsx.
 */
export default function Crest({ kind, name, seed, seat, size = 32, label = false }: { kind: CrestKind; name?: string | null; seed?: string | null; seat?: string | number | null; size?: number; label?: boolean }) {
  const rawId = useId();
  const clipId = `crest${rawId.replace(/[^A-Za-z0-9]/g, '')}`;
  const art = useMemo(() => crestArt(kind, seed ?? name, name, size, seat), [kind, seed, name, size, seat]);
  return (
    <Svg
      width={size}
      height={size}
      viewBox={art.viewBox}
      accessible={label}
      accessibilityLabel={label ? crestLabel(kind, name) : undefined}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
      testID={`crest-${kind}`}
    >
      <Defs>
        <ClipPath id={clipId}>
          <Path d={art.outline} />
        </ClipPath>
      </Defs>
      <Path d={art.outline} fill={art.fill} />
      {art.mark ? <Path d={art.mark.d} fill={art.mark.fill} clipPath={`url(#${clipId})`} /> : null}
      <Path d={art.outline} fill="none" stroke="#ffffff" strokeOpacity={art.rimOpacity} strokeWidth={art.rimWidth} clipPath={`url(#${clipId})`} />
      <SvgText x={art.textX} y={art.textY} textAnchor="middle" fontSize={art.fontSize} fontWeight="800" letterSpacing={-0.5} fill={art.ink}>
        {art.text}
      </SvgText>
    </Svg>
  );
}
