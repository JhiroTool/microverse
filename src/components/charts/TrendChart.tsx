import { useMemo, useState } from 'react';
import {
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';

import { downsamplePoints } from '@/engine/analytics/aggregation';
import { TICKS_PER_DAY, TICKS_PER_HOUR } from '@/domain/simulation/constants';
import { AppText } from '@/components/primitives/Text';
import { colors, radius, spacing } from '@/theme';

export interface ChartPoint {
  tick: number;
  day: number;
  value: number;
}

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  points: ChartPoint[];
}

export interface TrendChartProps {
  series: ChartSeries[];
  unit: string;
  height?: number;
  zeroBased?: boolean;
  maxPoints?: number;
}

const PADDING = { left: 48, right: 10, top: 14, bottom: 26 };

function tickLabel(tick: number): string {
  const day = Math.floor(tick / TICKS_PER_DAY) + 1;
  const hour = Math.floor((tick % TICKS_PER_DAY) / TICKS_PER_HOUR);
  return `Day ${day}, ${String(hour).padStart(2, '0')}:00`;
}

function shortNumber(value: number): string {
  if (Math.abs(value) >= 1000) {
    return `${(value / 1000).toFixed(1)}k`;
  }
  if (Math.abs(value) >= 10) {
    return value.toFixed(0);
  }
  return value.toFixed(1);
}

export function TrendChart({
  series,
  unit,
  height = 196,
  zeroBased = false,
  maxPoints = 90,
}: TrendChartProps) {
  const [width, setWidth] = useState(0);
  const [selectedTick, setSelectedTick] = useState<number | null>(null);

  const prepared = useMemo(
    () =>
      series.map((entry) => ({
        ...entry,
        points: downsamplePoints(entry.points, maxPoints),
      })),
    [maxPoints, series],
  );

  const allPoints = useMemo(
    () => prepared.flatMap((entry) => entry.points),
    [prepared],
  );
  const allTicks = useMemo(
    () => [...new Set(allPoints.map((point) => point.tick))].sort((left, right) => left - right),
    [allPoints],
  );

  const scale = useMemo(() => {
    if (allPoints.length === 0) {
      return { min: 0, max: 1 };
    }
    let min = Infinity;
    let max = -Infinity;
    for (const point of allPoints) {
      if (!Number.isFinite(point.value)) {
        continue;
      }
      min = Math.min(min, point.value);
      max = Math.max(max, point.value);
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return { min: 0, max: 1 };
    }
    if (zeroBased) {
      min = 0;
    }
    if (max === min) {
      const pad = Math.max(1, Math.abs(max) * 0.1);
      return { min: min - pad, max: max + pad };
    }
    const pad = (max - min) * 0.08;
    return { min: min - pad, max: max + pad };
  }, [allPoints, zeroBased]);

  const plotWidth = Math.max(0, width - PADDING.left - PADDING.right);
  const plotHeight = Math.max(0, height - PADDING.top - PADDING.bottom);
  const minTick = allTicks[0] ?? 0;
  const maxTick = allTicks[allTicks.length - 1] ?? 1;
  const tickSpan = Math.max(1, maxTick - minTick);

  const xForTick = (tick: number) =>
    PADDING.left + ((tick - minTick) / tickSpan) * plotWidth;
  const yForValue = (value: number) =>
    PADDING.top +
    plotHeight -
    ((value - scale.min) / Math.max(1e-9, scale.max - scale.min)) * plotHeight;

  const nearestTick = (x: number): number | null => {
    if (allTicks.length === 0 || plotWidth <= 0) {
      return null;
    }
    const ratio = Math.max(0, Math.min(1, (x - PADDING.left) / plotWidth));
    const target = minTick + ratio * tickSpan;
    let best = allTicks[0] as number;
    for (const tick of allTicks) {
      if (Math.abs(tick - target) < Math.abs(best - target)) {
        best = tick;
      }
    }
    return best;
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event: GestureResponderEvent) => {
          setSelectedTick(nearestTick(event.nativeEvent.locationX));
        },
        onPanResponderMove: (event: GestureResponderEvent) => {
          setSelectedTick(nearestTick(event.nativeEvent.locationX));
        },
      }),
    // nearestTick closes over current chart geometry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allTicks, plotWidth, minTick, tickSpan],
  );

  const selectedValues = useMemo(() => {
    if (selectedTick === null) {
      return [];
    }
    return prepared.map((entry) => {
      let closest: ChartPoint | null = null;
      for (const point of entry.points) {
        if (
          closest === null ||
          Math.abs(point.tick - selectedTick) < Math.abs(closest.tick - selectedTick)
        ) {
          closest = point;
        }
      }
      return { ...entry, point: closest };
    });
  }, [prepared, selectedTick]);

  const onLayout = (event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  };

  if (allPoints.length === 0) {
    return (
      <View style={[styles.empty, { height }]}> 
        <AppText variant="secondary" tone={colors.textSecondary}>
          No recorded samples in this period.
        </AppText>
      </View>
    );
  }

  const gridValues = [scale.max, (scale.max + scale.min) / 2, scale.min];

  return (
    <View
      style={styles.container}
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${series.map((entry) => entry.label).join(', ')} trend chart. ${allPoints.length} recorded values. Latest ${series
        .map((entry) => {
          const last = entry.points[entry.points.length - 1];
          return last ? `${entry.label} ${last.value.toFixed(1)} ${unit}` : null;
        })
        .filter(Boolean)
        .join(', ')}.`}
    >
      {width > 0 ? (
        <View style={{ height }} {...panResponder.panHandlers}>
          {gridValues.map((value, index) => {
            const y = yForValue(value);
            return (
              <View key={`grid-${index}`} style={[styles.gridLine, { top: y }]}>
                <AppText variant="caption" tone={colors.textDisabled} style={styles.axisLabel}>
                  {shortNumber(value)}
                </AppText>
              </View>
            );
          })}
          {prepared.map((entry) => {
            const points = entry.points;
            return (
              <View key={`series-${entry.id}`}>
                {points.map((point, index) => {
                  const next = points[index + 1];
                  if (!next) {
                    return null;
                  }
                  const x1 = xForTick(point.tick);
                  const y1 = yForValue(point.value);
                  const x2 = xForTick(next.tick);
                  const y2 = yForValue(next.value);
                  const length = Math.hypot(x2 - x1, y2 - y1);
                  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
                  return (
                    <View
                      key={`segment-${entry.id}-${point.tick}`}
                      style={[
                        styles.segment,
                        {
                          left: (x1 + x2) / 2 - length / 2,
                          top: (y1 + y2) / 2,
                          width: length,
                          backgroundColor: entry.color,
                          transform: [{ rotate: `${angle}deg` }],
                        },
                      ]}
                    />
                  );
                })}
                {points.map((point) => (
                  <View
                    key={`dot-${entry.id}-${point.tick}`}
                    style={[
                      styles.dot,
                      {
                        left: xForTick(point.tick) - 2,
                        top: yForValue(point.value) - 2,
                        backgroundColor: entry.color,
                      },
                    ]}
                  />
                ))}
              </View>
            );
          })}
          {selectedTick !== null ? (
            <View
              style={[
                styles.cursor,
                { left: xForTick(selectedTick), top: PADDING.top, height: plotHeight },
              ]}
            />
          ) : null}
          <View style={[styles.xLabel, { left: PADDING.left, top: height - 20 }]}>
            <AppText variant="caption" tone={colors.textDisabled}>
              Day {Math.floor(minTick / TICKS_PER_DAY) + 1}
            </AppText>
          </View>
          <View style={[styles.xLabel, { right: PADDING.right, top: height - 20 }]}>
            <AppText variant="caption" tone={colors.textDisabled}>
              Day {Math.floor(maxTick / TICKS_PER_DAY) + 1}
            </AppText>
          </View>
        </View>
      ) : (
        <View style={{ height }} />
      )}

      <View style={styles.legend}>
        {series.length > 1
          ? series.map((entry) => (
              <View key={`legend-${entry.id}`} style={styles.legendItem}>
                <View style={[styles.legendSwatch, { backgroundColor: entry.color }]} />
                <AppText variant="caption" tone={colors.textSecondary}>
                  {entry.label}
                </AppText>
              </View>
            ))
          : null}
      </View>

      {selectedValues.length > 0 && selectedTick !== null ? (
        <View style={styles.tooltip}>
          <AppText variant="caption" tone={colors.textPrimary}>
            {tickLabel(selectedTick)}
          </AppText>
          {selectedValues.map((entry) => (
            <AppText key={`tip-${entry.id}`} variant="caption" tone={entry.color}>
              {entry.label}: {entry.point ? `${entry.point.value.toFixed(1)} ${unit}` : 'No sample'}
            </AppText>
          ))}
        </View>
      ) : (
        <AppText variant="caption" tone={colors.textDisabled} style={styles.hint}>
          Tap or drag across the chart to inspect recorded samples.
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceSunken,
  },
  gridLine: {
    position: 'absolute',
    left: PADDING.left,
    right: PADDING.right,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  axisLabel: {
    position: 'absolute',
    left: -PADDING.left + 2,
    top: -8,
    width: PADDING.left - 6,
    textAlign: 'right',
    fontSize: 9,
    lineHeight: 14,
  },
  segment: {
    position: 'absolute',
    height: 1.5,
    opacity: 0.95,
  },
  dot: {
    position: 'absolute',
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  cursor: {
    position: 'absolute',
    width: StyleSheet.hairlineWidth,
    backgroundColor: colors.textSecondary,
  },
  xLabel: {
    position: 'absolute',
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  legendSwatch: {
    width: 12,
    height: 2,
    borderRadius: 1,
  },
  tooltip: {
    gap: 2,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.sm,
  },
  hint: {
    paddingHorizontal: spacing.xs,
  },
});
