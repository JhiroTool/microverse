import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/primitives/Button';
import { AppText } from '@/components/primitives/Text';
import type { WorldMetrics } from '@/domain/analytics/types';
import type { FoodWebGraph, RelationshipActivity } from '@/domain/observations/types';
import { buildFoodWeb, relationshipActivityNote } from '@/engine/analytics/foodWeb';
import { colors, radius, spacing } from '@/theme';

const NODE_WIDTH = 94;
const NODE_HEIGHT = 42;
const ROW_GAP = 60;

export function FoodWebSection({
  metrics,
  activity,
  onOpenCatalog,
}: {
  metrics: WorldMetrics;
  activity: RelationshipActivity;
  onOpenCatalog: () => void;
}) {
  const [includeAbsent, setIncludeAbsent] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const graph = useMemo(
    () => buildFoodWeb(metrics, includeAbsent),
    [includeAbsent, metrics],
  );
  const nodeById = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node])),
    [graph.nodes],
  );
  const positions = useMemo(() => positionNodes(graph, width), [graph, width]);
  const selected = selectedId ? nodeById.get(selectedId) ?? null : null;
  const selectedEdges = selectedId
    ? graph.edges.filter((edge) => edge.from === selectedId || edge.to === selectedId)
    : [];
  const graphHeight = useMemo(() => {
    const rows = Math.max(
      graph.columns.resources.length,
      graph.columns.vegetation.length,
      graph.columns.organisms.length,
      1,
    );
    return 24 + rows * ROW_GAP;
  }, [graph.columns]);

  return (
    <View style={styles.container}>
      <View style={styles.intro}>
        <AppText variant="secondary">
          Relationships come directly from species food and habitat definitions. Line style
          distinguishes consumption from pollination, decomposition and habitat dependency.
        </AppText>
        <View style={styles.legendRow}>
          <LegendLine label="Consumes / provides" dashed={false} />
          <LegendLine label="Pollination" dashed />
          <LegendLine label="Habitat" dashed={false} muted />
        </View>
      </View>

      <View style={styles.graphHeader}>
        <View style={styles.columnLabels} pointerEvents="none">
          <AppText variant="caption" tone={colors.textSecondary} style={styles.columnLabel}>
            Resources
          </AppText>
          <AppText variant="caption" tone={colors.textSecondary} style={styles.columnLabel}>
            Plants
          </AppText>
          <AppText variant="caption" tone={colors.textSecondary} style={styles.columnLabel}>
            Organisms
          </AppText>
        </View>
        <View style={[styles.graphCanvas, { height: graphHeight }]} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
          {positions && selectedId
            ? graph.edges.map((edge) => {
                const from = positions.get(edge.from);
                const to = positions.get(edge.to);
                if (!from || !to) {
                  return null;
                }
                const connected = edge.from === selectedId || edge.to === selectedId;
                if (!connected) {
                  return null;
                }
                return (
                  <GraphLine
                    key={`line-${edge.id}`}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    color={relationshipColor(edge.relationship)}
                    dashed={edge.relationship === 'pollinates'}
                    opacity={0.8}
                  />
                );
              })
            : positions
              ? graph.edges.map((edge) => {
                  const from = positions.get(edge.from);
                  const to = positions.get(edge.to);
                  if (!from || !to) {
                    return null;
                  }
                  return (
                    <GraphLine
                      key={`line-${edge.id}`}
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      color={relationshipColor(edge.relationship)}
                      dashed={edge.relationship === 'pollinates'}
                      opacity={0.13}
                    />
                  );
                })
              : null}

          {positions
            ? graph.nodes.map((node) => {
                const position = positions.get(node.id);
                if (!position) {
                  return null;
                }
                const isSelected = node.id === selectedId;
                return (
                  <Pressable
                    key={node.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${node.label}, ${node.present ? node.valueLabel : 'absent from this world'}`}
                    onPress={() => setSelectedId(isSelected ? null : node.id)}
                    style={({ pressed }) => [
                      styles.node,
                      {
                        left: position.x - NODE_WIDTH / 2,
                        top: position.y - NODE_HEIGHT / 2,
                        borderLeftColor: node.color,
                        borderColor: isSelected ? colors.sun : colors.border,
                        opacity: node.present ? 1 : 0.5,
                        backgroundColor: pressed ? colors.pressed : colors.surfaceRaised,
                      },
                    ]}
                  >
                    <AppText variant="caption" numberOfLines={1} style={styles.nodeLabel}>
                      {node.label}
                    </AppText>
                    <AppText variant="caption" tone={node.present ? colors.textSecondary : colors.textDisabled} numberOfLines={2}>
                      {node.valueLabel}
                    </AppText>
                  </Pressable>
                );
              })
            : null}
        </View>
      </View>

      <View style={styles.actions}>
        <Button
          label={includeAbsent ? 'Hide absent species' : 'Show absent species'}
          variant="secondary"
          onPress={() => setIncludeAbsent((current) => !current)}
          icon={includeAbsent ? 'eye-off' : 'eye'}
        />
        <Button label="Open species Catalog" variant="ghost" onPress={onOpenCatalog} />
      </View>

      <AppText variant="caption" tone={colors.textSecondary}>
        {relationshipActivityNote(activity)}
      </AppText>

      <View style={styles.detail}>
        {selected ? (
          <>
            <AppText variant="heading">{selected.label}</AppText>
            <AppText variant="secondary" tone={selected.present ? colors.textSecondary : colors.textDisabled}>
              {selected.present
                ? `${selected.valueLabel} · ${selected.role.replace(/_/g, ' ')}`
                : `Absent from this world · reference relationships only`}
            </AppText>
            {selectedEdges.length > 0 ? (
              selectedEdges.map((edge) => {
                const other = edge.from === selected.id ? nodeById.get(edge.to) : nodeById.get(edge.from);
                return (
                  <View key={`detail-${edge.id}`} style={styles.relationshipRow}>
                    <AppText variant="caption" tone={relationshipColor(edge.relationship)}>
                      {edge.relationship.toUpperCase()}
                    </AppText>
                    <AppText variant="secondary" style={styles.relationshipText}>
                      {edge.from === selected.id
                        ? `This node → ${other?.label ?? edge.to} (${edge.label})`
                        : `${other?.label ?? edge.from} → this node (${edge.label})`}
                    </AppText>
                  </View>
                );
              })
            ) : (
              <AppText variant="secondary" tone={colors.textSecondary}>
                No implemented relationship is recorded for this node.
              </AppText>
            )}
          </>
        ) : (
          <AppText variant="secondary" tone={colors.textSecondary}>
            Select a node to highlight its direct ecological relationships. Dashed lines mark
            pollination; solid resource lines do not imply prey consumption.
          </AppText>
        )}
      </View>
    </View>
  );
}

function positionNodes(graph: FoodWebGraph, width: number): Map<string, { x: number; y: number }> | null {
  if (width < 240) {
    return null;
  }
  const columns = [width / 6, width / 2, (width * 5) / 6];
  const map = new Map<string, { x: number; y: number }>();
  const groups = [graph.columns.resources, graph.columns.vegetation, graph.columns.organisms];
  groups.forEach((ids, columnIndex) => {
    ids.forEach((id, rowIndex) => {
      map.set(id, {
        x: columns[columnIndex] ?? 0,
        y: 22 + rowIndex * ROW_GAP,
      });
    });
  });
  return map;
}

function GraphLine({
  x1,
  y1,
  x2,
  y2,
  color,
  dashed,
  opacity,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  dashed: boolean;
  opacity: number;
}) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  if (length <= 0) {
    return null;
  }
  if (dashed) {
    const segments = Math.max(1, Math.floor(length / 8));
    return (
      <>
        {Array.from({ length: segments }, (_, index) => {
          const ratio = index / segments;
          const x = x1 + (x2 - x1) * ratio;
          const y = y1 + (y2 - y1) * ratio;
          return (
            <View
              key={`dash-${index}`}
              style={[
                styles.dash,
                {
                  left: x,
                  top: y,
                  width: Math.min(4, length / segments),
                  backgroundColor: color,
                  opacity,
                  transform: [{ rotate: `${angle}deg` }],
                },
              ]}
            />
          );
        })}
      </>
    );
  }
  return (
    <View
      style={[
        styles.line,
        {
          left: (x1 + x2) / 2 - length / 2,
          top: (y1 + y2) / 2,
          width: length,
          backgroundColor: color,
          opacity,
          transform: [{ rotate: `${angle}deg` }],
        },
      ]}
    />
  );
}

function LegendLine({ label, dashed, muted }: { label: string; dashed: boolean; muted?: boolean }) {
  return (
    <View style={styles.legendItem}>
      <View
        style={[
          styles.legendLine,
          { backgroundColor: muted ? colors.earth : dashed ? colors.sun : colors.accent },
          dashed && styles.legendDashed,
        ]}
      />
      <AppText variant="caption" tone={colors.textSecondary}>
        {label}
      </AppText>
    </View>
  );
}

function relationshipColor(relationship: string): string {
  if (relationship === 'pollinates') {
    return colors.sun;
  }
  if (relationship === 'habitat') {
    return colors.water;
  }
  if (relationship === 'recycles' || relationship === 'decomposes') {
    return colors.earth;
  }
  return colors.accent;
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  intro: {
    gap: spacing.sm,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  legendLine: {
    width: 18,
    height: 1.5,
  },
  legendDashed: {
    opacity: 0.7,
  },
  graphHeader: {
    gap: spacing.xs,
  },
  columnLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
  },
  columnLabel: {
    width: NODE_WIDTH,
    textAlign: 'center',
  },
  graphCanvas: {
    position: 'relative',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSunken,
    overflow: 'hidden',
  },
  node: {
    position: 'absolute',
    width: NODE_WIDTH,
    minHeight: NODE_HEIGHT,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xxs,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
    justifyContent: 'center',
    zIndex: 2,
  },
  nodeLabel: {
    color: colors.textPrimary,
    fontSize: 10,
    lineHeight: 13,
  },
  line: {
    position: 'absolute',
    height: 1,
    zIndex: 1,
  },
  dash: {
    position: 'absolute',
    height: 1,
    zIndex: 1,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  detail: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  relationshipRow: {
    gap: 1,
  },
  relationshipText: {
    fontSize: 13,
  },
});
