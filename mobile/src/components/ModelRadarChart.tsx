import React, { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Polygon, Text as SvgText } from 'react-native-svg';

import { useThemeMode } from '../context/ThemeModeContext';
import { radarPoints } from '../lib/playerQuickViewPresentation';
import type { SubRating } from '../lib/subRatings';

const SIZE_W = 260;
const SIZE_H = 236;
const FULL_WORD: Record<string, string> = { MKT: 'Market', OPP: 'Opportunity', SCR: 'Scarcity', ROLE: 'Role', DUR: 'Durability' };
const CENTER = SIZE_W / 2;
// A pentagon's visual mass sits below its circumcentre; nudge it down so the
// shape (not just the circle) is centered in its box, labels included.
const CENTER_Y = SIZE_H / 2 + 2;
const RADIUS = 52;
const RINGS = [0.5, 1];

function pointAt(index: number, count: number, fraction: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
  return { x: CENTER + Math.cos(angle) * RADIUS * fraction, y: CENTER_Y + Math.sin(angle) * RADIUS * fraction };
}

/**
 * Market/Opportunity/Scarcity/Role/Durability as a 5-axis radar: the same
 * real 0-99 values SubRatingRow shows as chips, drawn as a shape (web twin:
 * ModelRadarChart.tsx). Renders nothing unless every axis has a rating; the
 * caller falls back to the chip row (a missing axis plotted as 0 would read
 * as "worst", not "no read").
 */
export default function ModelRadarChart({ ratings }: { ratings: SubRating[] }) {
  const { colors } = useThemeMode();
  const points = useMemo(() => radarPoints(ratings), [ratings]);
  if (!points) return null;
  const count = points.length;
  const polygon = points
    .map((point, index) => {
      const p = pointAt(index, count, point.value / 99);
      return `${p.x},${p.y}`;
    })
    .join(' ');
  return (
    <View
      style={{ alignItems: 'center' }}
      accessible
      accessibilityLabel={`Model attributes: ${points.map((p) => `${p.label} ${p.value}`).join(', ')}`}
    >
      <Svg width={SIZE_W} height={SIZE_H}>
        {RINGS.map((fraction) => (
          <Polygon
            key={fraction}
            points={points.map((_, index) => {
              const p = pointAt(index, count, fraction);
              return `${p.x},${p.y}`;
            }).join(' ')}
            fill="none"
            stroke={colors.border}
            strokeWidth={1}
          />
        ))}
        {points.map((_, index) => {
          const p = pointAt(index, count, 1);
          return <Line key={`axis-${index}`} x1={CENTER} y1={CENTER_Y} x2={p.x} y2={p.y} stroke={colors.border} strokeWidth={1} />;
        })}
        <Polygon points={polygon} fill={colors.accent} fillOpacity={0.2} stroke={colors.accent} strokeWidth={1.5} />
        {points.map((point, index) => {
          const p = pointAt(index, count, point.value / 99);
          return <Circle key={`dot-${point.label}`} cx={p.x} cy={p.y} r={2.5} fill={colors.accent} />;
        })}
        {points.map((point, index) => {
          const p = pointAt(index, count, 1.2);
          const dx = p.x - CENTER;
          const anchor = Math.abs(dx) < 6 ? 'middle' : dx > 0 ? 'start' : 'end';
          const top = p.y < CENTER_Y - RADIUS * 0.8;
          const bottom = p.y > CENTER_Y + RADIUS * 0.3;
          const labelY = top ? p.y - 14 : bottom ? p.y + 8 : p.y - 2;
          return (
            <React.Fragment key={`label-${point.label}`}>
              <SvgText x={p.x} y={labelY} fontSize={12} fontWeight="700" fill={colors.textTertiary} textAnchor={anchor}>
                {FULL_WORD[point.label] ?? point.label}
              </SvgText>
              <SvgText x={p.x} y={labelY + 16} fontSize={15} fontWeight="800" fill={colors.textPrimary} textAnchor={anchor}>
                {String(Math.round(point.value))}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>
    </View>
  );
}
