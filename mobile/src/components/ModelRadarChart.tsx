import React, { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Text as SvgText } from 'react-native-svg';

import { useThemeMode } from '../context/ThemeModeContext';
import { radarPoints } from '../lib/playerQuickViewPresentation';
import type { SubRating } from '../lib/subRatings';

const MAX_W = 320;
const SIZE_H = 250;
/** Space a side label needs ("Opportunity") and the gap between a corner and its label. */
const LABEL_W = 78;
const LABEL_GAP = 9;
const FULL_WORD: Record<string, string> = { MKT: 'Market', OPP: 'Opportunity', SCR: 'Scarcity', ROLE: 'Role', DUR: 'Durability' };
// A pentagon's visual mass sits below its circumcentre; nudge it down so the
// shape (not just the circle) is centered in its box, labels included.
const CENTER_Y = SIZE_H / 2 + 2;
const RINGS = [0.5, 1];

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
  const windowWidth = useWindowDimensions().width;
  const [boxWidth, setBoxWidth] = useState<number | null>(null);
  if (!points) return null;
  const count = points.length;
  const width = Math.min(MAX_W, boxWidth ?? windowWidth - 64);
  const center = width / 2;
  const radius = Math.max(40, Math.min(76, (center - LABEL_W) / 0.95 - LABEL_GAP));
  const pointAt = (index: number, total: number, fraction: number): { x: number; y: number } => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
    return { x: center + Math.cos(angle) * radius * fraction, y: CENTER_Y + Math.sin(angle) * radius * fraction };
  };
  const polygon = points
    .map((point, index) => {
      const p = pointAt(index, count, point.value / 99);
      return `${p.x},${p.y}`;
    })
    .join(' ');
  return (
    <View
      style={{ alignItems: 'center' }}
      onLayout={(event) => setBoxWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={`Model attributes: ${points.map((p) => `${p.label} ${p.value}`).join(', ')}`}
    >
      <Svg width={width} height={SIZE_H}>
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
          return <Line key={`axis-${index}`} x1={center} y1={CENTER_Y} x2={p.x} y2={p.y} stroke={colors.border} strokeWidth={1} />;
        })}
        <Polygon points={polygon} fill={colors.accent} fillOpacity={0.2} stroke={colors.accent} strokeWidth={1.5} />
        {points.map((point, index) => {
          const p = pointAt(index, count, point.value / 99);
          return <Circle key={`dot-${point.label}`} cx={p.x} cy={p.y} r={2.5} fill={colors.accent} />;
        })}
        {points.map((point, index) => {
          const p = pointAt(index, count, 1 + LABEL_GAP / radius);
          const dx = p.x - center;
          const anchor = Math.abs(dx) < 6 ? 'middle' : dx > 0 ? 'start' : 'end';
          const top = p.y < CENTER_Y - radius * 0.8;
          const bottom = p.y > CENTER_Y + radius * 0.3;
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
