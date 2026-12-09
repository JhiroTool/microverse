import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { BarChart } from '@/components/charts/BarChart';
import { TrendChart, type ChartSeries } from '@/components/charts/TrendChart';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/primitives/Button';
import { IconButton } from '@/components/primitives/IconButton';
import { SectionHeading } from '@/components/primitives/SectionHeading';
import { AppText } from '@/components/primitives/Text';
import { WorldPreview } from '@/components/world/WorldPreview';
import { useToast } from '@/components/feedback/Toast';
import {
  getMetricDefinition,
  type AnalyticsEvent,
  type AnalyticsEventCategory,
  type MetricId,
} from '@/domain/analytics/types';
import { getBiome } from '@/domain/biomes';
import { getOrganismSpecies, ORGANISM_SPECIES_LIST } from '@/domain/organisms/species';
import type { OrganismSpeciesId } from '@/domain/organisms/types';
import { TICKS_PER_DAY, TICKS_PER_HOUR } from '@/domain/simulation/constants';
import { getSpecies as getPlantSpecies, SPECIES_LIST } from '@/domain/vegetation/species';
import {
  VEGETATION_STAGES,
  VEGETATION_STAGE_LABELS,
  type VegetationSpeciesId,
} from '@/domain/vegetation/types';
import { metricValue } from '@/engine/analytics/metrics';
import { FoodWebSection } from '@/features/observatory/FoodWebSection';
import { SnapshotComparisonModal } from '@/features/observatory/SnapshotComparisonModal';
import type { TerrainOverlayId } from '@/rendering/environment/overlay';
import { shareObservationReport } from '@/services/observationExportService';
import {
  clearObservatoryArchivedHistory,
  clearObservatoryHistory,
  getObservatoryData,
  getObservatorySeries,
  getObservatorySpeciesHistory,
  loadObservatoryEvents,
  type ObservatoryData,
} from '@/services/observatoryService';
import { colors, radius, spacing } from '@/theme';

type Tab = 'overview' | 'environment' | 'life' | 'resources' | 'events';
type Range = 7 | 14 | 30 | 90 | 'all';
type SeriesPoint = { tick: number; day: number; value: number };
type SeriesState = { key: string; points: SeriesPoint[]; error: string | null } | null;

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'environment', label: 'Environment' },
  { id: 'life', label: 'Life' },
  { id: 'resources', label: 'Resources' },
  { id: 'events', label: 'Events' },
];

const RANGES: { value: Range; label: string }[] = [
  { value: 7, label: '7 days' },
  { value: 14, label: '14 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 'all', label: 'All' },
];

const ENVIRONMENT_METRICS: MetricId[] = [
  'temperature',
  'humidity',
  'sunlight',
  'rainfall',
  'waterCoverage',
  'waterLevel',
  'soilMoisture',
];

const RESOURCE_METRICS: MetricId[] = [
  'soilNutrients',
  'organicMatter',
  'nectar',
  'aquaticFood',
  'waterLevel',
  'soilMoisture',
];

const EVENT_FILTERS: { value: AnalyticsEventCategory | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'biological', label: 'Biological' },
  { value: 'environment', label: 'Environment' },
  { value: 'user', label: 'Interventions' },
  { value: 'offline', label: 'Offline' },
  { value: 'world', label: 'Snapshots' },
];

export function ObservatoryScreen({ worldId }: { worldId: string | undefined }) {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('overview');
  const [range, setRange] = useState<Range>(7);
  const [data, setData] = useState<ObservatoryData | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);
  const [events, setEvents] = useState<AnalyticsEvent[]>([]);
  const [eventFilter, setEventFilter] = useState<AnalyticsEventCategory | 'all'>('all');
  const [eventLoading, setEventLoading] = useState(false);

  const loading = worldId !== undefined && data === null && error === null;

  useEffect(() => {
    if (!worldId) {
      return;
    }
    let active = true;
    getObservatoryData(worldId, range)
      .then((next) => {
        if (active) {
          setData(next);
          setEvents(next.events);
          setError(null);
        }
      })
      .catch((caught) => {
        if (active) {
          setError(
            caught instanceof Error
              ? caught.message
              : 'The Observatory could not read this world.',
          );
        }
      })
      .finally(() => {
        if (active) {
          setRefreshing(false);
        }
      });
    return () => {
      active = false;
    };
  }, [range, reloadToken, worldId]);

  useEffect(() => {
    if (!worldId) {
      return;
    }
    let active = true;
    loadObservatoryEvents(worldId, eventFilter)
      .then((next) => {
        if (active) {
          setEvents(next);
        }
      })
      .catch(() => {
        if (active) {
          setEvents([]);
        }
      })
      .finally(() => {
        if (active) {
          setEventLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [eventFilter, reloadToken, worldId]);

  const changeRange = (next: Range) => {
    if (next === range) {
      return;
    }
    setRange(next);
    setData(null);
    setError(null);
    setRefreshing(false);
  };

  const refresh = () => {
    setError(null);
    setRefreshing(true);
    setReloadToken((current) => current + 1);
  };

  const retry = () => {
    setData(null);
    setError(null);
    setRefreshing(false);
    setReloadToken((current) => current + 1);
  };

  const reloadAfterClear = () => {
    setData(null);
    setError(null);
    setRefreshing(false);
    setReloadToken((current) => current + 1);
  };

  const changeEventFilter = (next: AnalyticsEventCategory | 'all') => {
    setEventLoading(true);
    setEventFilter(next);
  };

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/worlds');
  };

  const openWorld = (overlay?: TerrainOverlayId, x?: number, y?: number) => {
    if (!worldId) {
      return;
    }
    router.push({
      pathname: '/world/[worldId]',
      params: {
        worldId,
        ...(overlay ? { overlay } : {}),
        ...(x !== undefined && y !== undefined ? { x: String(x), y: String(y) } : {}),
      },
    });
  };

  const exportReport = async (format: 'csv' | 'json') => {
    if (!worldId || exporting) {
      return;
    }
    setExporting(format);
    try {
      const result = await shareObservationReport({ worldId, rangeDays: range, format });
      toast.show(
        result.recordCount === 0
          ? 'Report prepared with no samples in the selected period'
          : `Prepared ${result.recordCount} observation records`,
      );
    } catch (caught) {
      toast.show(caught instanceof Error ? caught.message : 'The report could not be exported.');
    } finally {
      setExporting(null);
    }
  };

  const clearHistory = (archivedOnly: boolean) => {
    if (!worldId) {
      return;
    }
    Alert.alert(
      archivedOnly ? 'Clear archived observation timelines?' : 'Clear this world’s observation history?',
      archivedOnly
        ? 'This removes observations from earlier history segments. The active segment, world, terrain, organisms and snapshots are unchanged.'
        : 'This removes all recorded observation samples and events for this world. The living world, terrain, organisms, simulation clock and snapshots are unchanged. Deleted observations cannot be recovered.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear history',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                if (archivedOnly) {
                  await clearObservatoryArchivedHistory(worldId);
                } else {
                  await clearObservatoryHistory(worldId);
                }
                toast.show('Observation history cleared; the world was not modified');
                reloadAfterClear();
              } catch (caught) {
                toast.show(caught instanceof Error ? caught.message : 'History could not be cleared.');
              }
            })();
          },
        },
      ],
    );
  };

  if (loading) {
    return (
      <Screen edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
          <AppText variant="secondary" tone={colors.textSecondary}>
            Reading recorded ecosystem observations…
          </AppText>
        </View>
      </Screen>
    );
  }

  if (error || !data) {
    const message = worldId ? error : 'This world is not available.';
    return (
      <Screen scroll edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.header}>
          <IconButton icon="chevron-left" accessibilityLabel="Back" onPress={goBack} />
          <AppText variant="heading">Observatory</AppText>
        </View>
        <View style={styles.emptyPanel}>
          <AppText variant="heading">Observation unavailable</AppText>
          <AppText variant="secondary" tone={colors.textSecondary}>
            {message ?? 'This world has no readable observation state.'}
          </AppText>
          {worldId ? <Button label="Try again" onPress={retry} /> : null}
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.header}>
        <IconButton icon="chevron-left" accessibilityLabel="Back" onPress={goBack} />
        <View style={styles.headerCopy}>
          <AppText variant="heading">Observatory</AppText>
          <AppText variant="caption" tone={colors.textSecondary} numberOfLines={1}>
            {data.state.world.name} · committed state
          </AppText>
        </View>
        <IconButton
          icon="refresh-cw"
          accessibilityLabel="Refresh observations"
          onPress={refresh}
          disabled={refreshing}
        />
      </View>

      <TabStrip tab={tab} onChange={setTab} />
      <RangeChips range={range} onChange={changeRange} />

      {tab === 'overview' ? (
        <OverviewSection
          data={data}
          range={range}
          onOpenComparison={() => setComparisonOpen(true)}
          onOpenCatalog={() => router.push('/catalog')}
          onOpenWorld={openWorld}
          onExport={exportReport}
          exporting={exporting}
          onClearHistory={clearHistory}
        />
      ) : null}
      {tab === 'environment' ? (
        <EnvironmentSection data={data} range={range} worldId={data.state.world.id} />
      ) : null}
      {tab === 'life' ? (
        <LifeSection
          data={data}
          range={range}
          worldId={data.state.world.id}
          onOpenCatalog={() => router.push('/catalog')}
          onOpenComparison={() => setComparisonOpen(true)}
        />
      ) : null}
      {tab === 'resources' ? (
        <ResourcesSection data={data} range={range} worldId={data.state.world.id} />
      ) : null}
      {tab === 'events' ? (
        <EventsSection
          data={data}
          events={events}
          filter={eventFilter}
          loading={eventLoading}
          onFilter={changeEventFilter}
          onClearHistory={clearHistory}
          onLocate={(x, y) => openWorld(undefined, x, y)}
        />
      ) : null}

      {refreshing ? (
        <AppText variant="caption" tone={colors.sun}>
          Refreshing committed observations…
        </AppText>
      ) : null}

      {comparisonOpen ? (
        <SnapshotComparisonModal
          visible
          world={data.state.world}
          snapshots={data.snapshots}
          onClose={() => setComparisonOpen(false)}
        />
      ) : null}
    </Screen>
  );
}

function TabStrip({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  return (
    <View style={styles.tabStrip} accessibilityLabel="Observatory sections">
      {TABS.map((entry) => {
        const selected = entry.id === tab;
        return (
          <Pressable
            key={entry.id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(entry.id)}
            style={[styles.tab, selected && styles.tabSelected]}
          >
            <AppText variant="secondary" tone={selected ? colors.textPrimary : colors.textSecondary}>
              {entry.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function RangeChips({ range, onChange }: { range: Range; onChange: (range: Range) => void }) {
  return (
    <View style={styles.rangeRow}>
      <AppText variant="caption" tone={colors.textSecondary}>
        HISTORY
      </AppText>
      <View style={styles.rangeChips}>
        {RANGES.map((entry) => {
          const selected = entry.value === range;
          return (
            <Pressable
              key={entry.label}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(entry.value)}
              style={[styles.rangeChip, selected && styles.rangeChipSelected]}
            >
              <AppText variant="caption" tone={selected ? colors.sun : colors.textSecondary}>
                {entry.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function OverviewSection({
  data,
  range,
  onOpenComparison,
  onOpenCatalog,
  onOpenWorld,
  onExport,
  exporting,
  onClearHistory,
}: {
  data: ObservatoryData;
  range: Range;
  onOpenComparison: () => void;
  onOpenCatalog: () => void;
  onOpenWorld: (overlay?: TerrainOverlayId, x?: number, y?: number) => void;
  onExport: (format: 'csv' | 'json') => void;
  exporting: 'csv' | 'json' | null;
  onClearHistory: (archivedOnly: boolean) => void;
}) {
  const metrics = data.metrics;
  const plantSeries: ChartSeries = {
    id: 'plants',
    label: 'Living plants',
    color: colors.accent,
    points: data.series.plantPopulation,
  };
  const organismSeries: ChartSeries = {
    id: 'organisms',
    label: 'Living organisms',
    color: colors.water,
    points: data.series.organismPopulation,
  };
  const recentEvents = data.events.slice(0, 4);
  const summaryObservation =
    data.stress[0]?.title ??
    data.conditions.find((dimension) => dimension.status === 'stress')?.summary ??
    data.conditions[0]?.summary ??
    'No observation summary is available yet.';

  return (
    <>
      <View style={styles.worldSummary}>
        <WorldPreview world={data.state.world} size={104} />
        <View style={styles.worldSummaryCopy}>
          <AppText variant="caption" tone={colors.sun}>
            ECOSYSTEM FIELD NOTE
          </AppText>
          <AppText variant="heading">{data.state.world.name}</AppText>
          <AppText variant="secondary" tone={colors.textSecondary}>
            Day {metrics.simulatedDay}, {String(metrics.simulatedHour).padStart(2, '0')}:00 · tick{' '}
            {metrics.tick}
          </AppText>
          <AppText variant="secondary">{summaryObservation}</AppText>
        </View>
      </View>

      <Section eyebrow="WORLD STATE" title="Simulation context" description="Configuration is shown separately from measured conditions.">
        <MetricLine label="Biome" value={data.state.world.biomeId.replace(/_/g, ' ')} />
        <MetricLine label="Dimensions" value={`${data.state.world.width} × ${data.state.world.height} tiles`} />
        <MetricLine label="Simulation status" value={data.state.simulation.status} />
        <MetricLine label="Simulation revision" value={String(metrics.worldRevision)} />
        <MetricLine label="Rules version" value={String(metrics.simulationRulesVersion)} />
      </Section>

      <View style={styles.statGrid}>
        <Stat label="Living plants" value={formatCount(metrics.vegetation.living)} note="entities" />
        <Stat label="Living organisms" value={formatCount(metrics.organisms.living)} note="entities" />
        <Stat
          label="Species richness"
          value={String(metrics.combinedSpeciesRichness)}
          note={`${metrics.vegetationSpeciesRichness} plant · ${metrics.organismSpeciesRichness} organism`}
        />
        <Stat
          label="Average health"
          value={
            metrics.vegetation.averageHealthPct === null && metrics.organisms.averageHealthPct === null
              ? 'N/A'
              : `${formatPercent(metrics.vegetation.averageHealthPct)} / ${formatPercent(metrics.organisms.averageHealthPct)}`
          }
          note="plants / organisms"
        />
      </View>

      <Section eyebrow="POPULATION" title="Recent population trend" description="Recorded sample boundaries, not rendered frames.">
        <TrendChart series={[plantSeries, organismSeries]} unit="individuals" zeroBased height={210} />
        <HistoryNote data={data} range={range} />
      </Section>

      <Section eyebrow="ENVIRONMENT" title="Current conditions">
        <MetricLine label="Ambient temperature" value={`${metrics.environmental.temperatureC.toFixed(1)} °C`} />
        <MetricLine label="Atmospheric humidity" value={`${metrics.environmental.humidityPct.toFixed(0)} %`} />
        <MetricLine label="Surface-water coverage" value={`${metrics.environmental.waterCoveragePct.toFixed(1)} %`} />
        <MetricLine label="Mean soil moisture" value={`${metrics.environmental.meanSoilMoisture.toFixed(0)} / 255`} />
        <MetricLine label="Mean available nutrients" value={`${metrics.environmental.meanSoilNutrients.toFixed(0)} / 255`} />
      </Section>

      <Section eyebrow="CONDITION" title="Ecosystem dimensions">
        {data.conditions.map((dimension) => (
          <ConditionRow key={dimension.id} dimension={dimension} />
        ))}
      </Section>

      <Section eyebrow="OBSERVATIONS" title="What the current state suggests">
        {data.stress.slice(0, 3).map((observation) => (
          <ObservationRow
            key={observation.id}
            severity={observation.severity}
            title={observation.title}
            detail={observation.detail}
            action={
              observation.overlay
                ? () => onOpenWorld(overlayFor(observation.overlay), observation.x, observation.y)
                : undefined
            }
            actionLabel="Locate in Studio"
          />
        ))}
        {data.trends.slice(0, 3).map((observation) => (
          <ObservationRow
            key={observation.id}
            severity={observation.severity}
            title={observation.title}
            detail={observation.detail}
          />
        ))}
        {data.stress.length === 0 && data.trends.length === 0 ? (
          <AppText variant="secondary" tone={colors.textSecondary}>
            No threshold-based stress observation or recorded trend is available for this period.
          </AppText>
        ) : null}
      </Section>

      <Section eyebrow="RECENT RECORDED EVENTS" title="Timeline highlights">
        {recentEvents.length > 0 ? (
          recentEvents.map((event) => (
            <EventRow
              key={event.id}
              event={event}
              onLocate={
                event.x !== null && event.y !== null
                  ? () => onOpenWorld(undefined, event.x ?? undefined, event.y ?? undefined)
                  : undefined
              }
            />
          ))
        ) : (
          <AppText variant="secondary" tone={colors.textSecondary}>
            No ecological events have been recorded for this timeline yet.
          </AppText>
        )}
      </Section>

      <Section eyebrow="OBSERVATION TOOLS" title="Compare, inspect and export">
        <View style={styles.buttonRow}>
          <Button label="Open World Studio" variant="secondary" icon="arrow-up-right" onPress={() => onOpenWorld()} />
          <Button label="Compare snapshots" variant="secondary" icon="layers" onPress={onOpenComparison} />
          <Button label="Species catalog" variant="secondary" icon="share-2" onPress={onOpenCatalog} />
        </View>
        <View style={styles.buttonRow}>
          <Button
            label={exporting === 'csv' ? 'Preparing CSV…' : 'Export CSV'}
            variant="secondary"
            icon="download"
            onPress={() => onExport('csv')}
            loading={exporting === 'csv'}
            disabled={exporting !== null}
          />
          <Button
            label={exporting === 'json' ? 'Preparing JSON…' : 'Export JSON'}
            variant="secondary"
            icon="code"
            onPress={() => onExport('json')}
            loading={exporting === 'json'}
            disabled={exporting !== null}
          />
        </View>
        <AppText variant="caption" tone={colors.textSecondary}>
          Reports use recorded samples in the selected {rangeLabel(range)} window. Exports stay on this
          device and are handed to Android sharing only when you choose.
        </AppText>
      </Section>

      <Section eyebrow="STORAGE" title="Observation history">
        <MetricLine label="Recorded samples" value={String(data.usage.samples)} />
        <MetricLine label="Species records" value={String(data.usage.speciesRows)} />
        <MetricLine label="Daily aggregates" value={String(data.usage.dailyRows)} />
        <MetricLine label="Timeline segments" value={String(data.usage.segments)} />
        <MetricLine label="Estimated size" value={formatBytes(data.usage.estimatedBytes)} />
        <AppText variant="caption" tone={colors.textSecondary}>
          High-resolution samples cover 30 simulated days; daily aggregates cover 365 days. Manual
          snapshots are never deleted by observation retention.
        </AppText>
        <View style={styles.buttonRow}>
          <Button label="Clear archived timelines" variant="secondary" onPress={() => onClearHistory(true)} />
          <Button label="Clear world observations" variant="destructive" onPress={() => onClearHistory(false)} />
        </View>
      </Section>
    </>
  );
}

function EnvironmentSection({
  data,
  range,
  worldId,
}: {
  data: ObservatoryData;
  range: Range;
  worldId: string;
}) {
  const [metric, setMetric] = useState<MetricId>('temperature');
  const [series, setSeries] = useState<SeriesState>(null);
  const definition = getMetricDefinition(metric);
  const current = metricValue(data.metrics, metric);
  const seriesKey = `${worldId}:${metric}:${range}`;

  useEffect(() => {
    let active = true;
    getObservatorySeries({ worldId, metric, rangeDays: range })
      .then((result) => {
        if (active) {
          setSeries({ key: seriesKey, points: result.points, error: null });
        }
      })
      .catch((caught) => {
        if (active) {
          setSeries({
            key: seriesKey,
            points: [],
            error: caught instanceof Error ? caught.message : 'This series could not be read.',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [metric, range, seriesKey, worldId]);

  const loading = series?.key !== seriesKey;
  const points = useMemo(
    () => (series?.key === seriesKey ? series.points : []),
    [series, seriesKey],
  );
  const seriesError = series?.key === seriesKey ? series.error : null;
  const stats = useMemo(() => summarizePoints(points), [points]);
  const controls = data.state.simulation.controls;
  const climate = getBiome(data.state.world.biomeId).environment.climate;
  const metrics = useMemo<MetricId[]>(() => {
    const freezingRelevant =
      climate.snowEligible ||
      (data.metrics.environmental.snowCoveragePct ?? 0) > 0 ||
      (data.metrics.environmental.frozenWaterCoveragePct ?? 0) > 0;
    return [
      ...ENVIRONMENT_METRICS,
      ...(freezingRelevant ? (['snowCoverage', 'frozenWater'] as MetricId[]) : []),
      'liquidHabitat',
    ];
  }, [climate.snowEligible, data.metrics.environmental]);

  return (
    <>
      <Section eyebrow="ENVIRONMENT" title="Recorded environmental history">
        <MetricChips metrics={metrics} selected={metric} onSelect={setMetric} />
        {loading ? (
          <View style={styles.chartLoading}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : (
          <TrendChart
            series={[{ id: metric, label: definition.shortLabel, color: metricColor(metric), points }]}
            unit={definition.unit}
            zeroBased={definition.zeroBased}
            height={210}
          />
        )}
        <AppText variant="caption" tone={colors.textSecondary}>
          Current {definition.shortLabel.toLowerCase()}: {formatMetricValue(metric, current)} {definition.unit}.{' '}
          {definition.description}
        </AppText>
        {stats ? (
          <View style={styles.statGridSmall}>
            <Stat label="Minimum" value={formatMetricValue(metric, stats.min)} note={definition.unit} />
            <Stat label="Average" value={formatMetricValue(metric, stats.mean)} note={definition.unit} />
            <Stat label="Maximum" value={formatMetricValue(metric, stats.max)} note={definition.unit} />
          </View>
        ) : (
          <AppText variant="secondary" tone={colors.textSecondary}>
            Insufficient recorded values for minimum, average or maximum in this period.
          </AppText>
        )}
        {seriesError ? <AppText variant="caption" tone={colors.danger}>{seriesError}</AppText> : null}
        <HistoryNote data={data} range={range} />
      </Section>

      {metric === 'temperature' ? (
        <Section eyebrow="TEMPERATURE" title="Measured ambient temperature">
          <MetricLine label="Current ambient" value={`${data.metrics.environmental.temperatureC.toFixed(1)} °C`} />
          <MetricLine label="Baseline target (user setting)" value={`${controls.baselineTemperature.toFixed(1)} °C`} />
          <AppText variant="caption" tone={colors.textSecondary}>
            The baseline is a simulation control, not a measured environmental value. The recorded
            line is the actual simulated ambient temperature after daylight, rainfall, and inertia.
          </AppText>
        </Section>
      ) : null}

      {metric === 'waterCoverage' || metric === 'waterLevel' || metric === 'soilMoisture' || metric === 'rainfall' ? (
        <Section eyebrow="WATER" title="Water and moisture state">
          <MetricLine label="Surface-water coverage" value={`${data.metrics.environmental.waterCoveragePct.toFixed(1)} % of all tiles`} />
          <MetricLine label="Mean water depth" value={`${data.metrics.environmental.meanWaterLevel.toFixed(1)} / 255`} />
          <MetricLine label="Mean soil moisture" value={`${data.metrics.environmental.meanSoilMoisture.toFixed(0)} / 255`} />
          <MetricLine label="Watered tiles" value={`${data.metrics.resources.aquaticTiles}`} />
          <MetricLine label="Current rainfall" value={`${data.metrics.environmental.rainfallPct.toFixed(0)} % intensity`} />
          <AppText variant="caption" tone={colors.textSecondary}>
            These are state measurements. Microverse does not record a complete water balance for
            evaporation, drainage, plant uptake, or organism consumption, so no such attribution is
            shown.
          </AppText>
        </Section>
      ) : null}

      <Section eyebrow="STRESS" title="Environmental stress observations">
        {data.stress.filter((entry) => entry.category === 'vegetation' || entry.category === 'water').length > 0 ? (
          data.stress
            .filter((entry) => entry.category === 'vegetation' || entry.category === 'water')
            .map((entry) => (
              <ObservationRow
                key={entry.id}
                severity={entry.severity}
                title={entry.title}
                detail={entry.detail}
              />
            ))
        ) : (
          <AppText variant="secondary" tone={colors.textSecondary}>
            No plant or water stress reason is currently present under the implemented thresholds.
          </AppText>
        )}
      </Section>
    </>
  );
}

function LifeSection({
  data,
  range,
  worldId,
  onOpenCatalog,
  onOpenComparison,
}: {
  data: ObservatoryData;
  range: Range;
  worldId: string;
  onOpenCatalog: () => void;
  onOpenComparison: () => void;
}) {
  const [kind, setKind] = useState<'vegetation' | 'organism'>('vegetation');
  const [speciesId, setSpeciesId] = useState<string>('grass');
  const [series, setSeries] = useState<SeriesState>(null);
  const definitions = kind === 'vegetation' ? SPECIES_LIST : ORGANISM_SPECIES_LIST;
  const effectiveSpeciesId = definitions.some((species) => species.id === speciesId)
    ? speciesId
    : kind === 'vegetation'
      ? 'grass'
      : 'earthworm';
  const seriesKey = `${worldId}:${effectiveSpeciesId}:${range}`;

  useEffect(() => {
    let active = true;
    getObservatorySpeciesHistory({ worldId, speciesId: effectiveSpeciesId, rangeDays: range })
      .then((result) => {
        if (active) {
          setSeries({ key: seriesKey, points: result.points, error: null });
        }
      })
      .catch(() => {
        if (active) {
          setSeries({ key: seriesKey, points: [], error: null });
        }
      });
    return () => {
      active = false;
    };
  }, [effectiveSpeciesId, range, seriesKey, worldId]);

  const loading = series?.key !== seriesKey;
  const points = series?.key === seriesKey ? series.points : [];
  const totalPoints = kind === 'vegetation' ? data.series.plantPopulation : data.series.organismPopulation;
  const totalColor = kind === 'vegetation' ? colors.accent : colors.water;
  const selectedName =
    kind === 'vegetation'
      ? getPlantSpecies(effectiveSpeciesId as VegetationSpeciesId).name
      : getOrganismSpecies(effectiveSpeciesId as OrganismSpeciesId).name;
  const populations: Partial<Record<string, number>> =
    kind === 'vegetation'
      ? data.metrics.vegetation.populations
      : data.metrics.organisms.populations;
  const latestRows = (data.latest?.species ?? []).filter((row) => row.category === kind);
  const previousRows = (data.previous?.species ?? []).filter((row) => row.category === kind);
  const selectedRow = latestRows.find((row) => row.speciesId === effectiveSpeciesId) ?? null;
  const previousSelected = previousRows.find((row) => row.speciesId === effectiveSpeciesId) ?? null;
  const distribution = (
    kind === 'vegetation'
      ? SPECIES_LIST.map((species) => ({
          id: species.id,
          label: species.name,
          value: populations[species.id] ?? 0,
          color: species.visual.color,
        }))
      : ORGANISM_SPECIES_LIST.map((species) => ({
          id: species.id,
          label: species.name,
          value: populations[species.id] ?? 0,
          color: species.visual.color,
        }))
  ).filter((entry) => entry.value > 0);

  const totals = latestRows.reduce(
    (accumulator, row) => ({
      births: accumulator.births + row.births,
      naturalDeaths: accumulator.naturalDeaths + row.naturalDeaths,
      predationDeaths: accumulator.predationDeaths + row.predationDeaths,
      introductions: accumulator.introductions + row.introductions,
      removals: accumulator.removals + row.removals,
    }),
    { births: 0, naturalDeaths: 0, predationDeaths: 0, introductions: 0, removals: 0 },
  );

  return (
    <>
      <Section eyebrow="LIFE" title="Population history">
        <View style={styles.kindRow}>
          <Choice
            label="Vegetation"
            selected={kind === 'vegetation'}
            onPress={() => {
              setKind('vegetation');
              setSpeciesId('grass');
            }}
          />
          <Choice
            label="Organisms"
            selected={kind === 'organism'}
            onPress={() => {
              setKind('organism');
              setSpeciesId('earthworm');
            }}
          />
        </View>
        <SpeciesChips
          kind={kind}
          selected={effectiveSpeciesId}
          onSelect={setSpeciesId}
          populations={populations}
        />
        {loading ? (
          <View style={styles.chartLoading}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : (
          <TrendChart
            series={[
              {
                id: 'total',
                label: kind === 'vegetation' ? 'All plants' : 'All organisms',
                color: totalColor,
                points: totalPoints,
              },
              {
                id: 'species',
                label: selectedName,
                color: kind === 'vegetation' ? colors.sun : colors.earth,
                points,
              },
            ]}
            unit="individuals"
            zeroBased
            height={210}
          />
        )}
        <AppText variant="caption" tone={colors.textSecondary}>
          {selectedName} currently has {formatCount(selectedRow?.population ?? 0)} living individuals.
          {latestRows.length === 0
            ? ' No recorded sample exists yet for this timeline.'
            : ' Counts come from the latest six-hour observation sample.'}
        </AppText>
        <HistoryNote data={data} range={range} />
      </Section>

      <Section eyebrow="DISTRIBUTION" title={`Current ${kind === 'vegetation' ? 'vegetation' : 'organism'} species`}>
        {distribution.length > 0 ? (
          <BarChart data={distribution} unit="individuals" />
        ) : (
          <AppText variant="secondary" tone={colors.textSecondary}>
            No living {kind === 'vegetation' ? 'plants' : 'organisms'} are represented. This is not
            treated as a condition failure.
          </AppText>
        )}
      </Section>

      {kind === 'vegetation' ? (
        <Section eyebrow="GROWTH STAGES" title="Living vegetation by stage">
          {data.metrics.vegetation.living > 0 ? (
            <BarChart
              unit="plants"
              data={VEGETATION_STAGES.filter((stage) => stage !== 'dead').map((stage) => ({
                id: stage,
                label: VEGETATION_STAGE_LABELS[stage],
                value: data.state.vegetation.entities.filter(
                  (entity) => !entity.dead && entity.stage === stage,
                ).length,
                color: stageColor(stage),
              }))}
            />
          ) : (
            <AppText variant="secondary" tone={colors.textSecondary}>
              Growth-stage distribution is not applicable without living vegetation.
            </AppText>
          )}
          <MetricLine
            label="Vegetation coverage"
            value={`${data.metrics.vegetation.coveragePct.toFixed(1)} % of world tiles`}
          />
          <MetricLine
            label="Decomposing plant records"
            value={String(data.metrics.vegetation.deadRecords)}
          />
          <AppText variant="caption" tone={colors.textSecondary}>
            Stage counts come from the committed vegetation entities. Average plant health is{' '}
            {formatPercent(data.metrics.vegetation.averageHealthPct)} and is not applicable when no
            plant is alive. Total biomass is {data.metrics.vegetation.totalBiomass.toFixed(1)} biomass
            units. Dead records may be removed as decomposition completes, so their count is not a
            lifetime mortality total.
          </AppText>
        </Section>
      ) : (
        <Section eyebrow="ORGANISM CONDITION" title="Current organism state">
          <MetricLine label="Average organism health" value={formatPercent(data.metrics.organisms.averageHealthPct)} />
          <MetricLine label="Average energy" value={formatPercent(data.metrics.organisms.averageEnergyPct)} />
          <MetricLine label="Average hunger" value={formatPercent(data.metrics.organisms.averageHungerPct)} />
          <MetricLine label="Critically hungry" value={String(data.metrics.organisms.criticallyHungry)} />
          <MetricLine label="Immature organisms" value={String(data.metrics.organisms.immature)} />
          <MetricLine label="Stressed organisms" value={String(data.metrics.organisms.stressed)} />
          {data.stress.filter((entry) => entry.category === 'organisms' || entry.category === 'resources').length > 0 ? (
            data.stress
              .filter((entry) => entry.category === 'organisms' || entry.category === 'resources')
              .map((entry) => (
                <ObservationRow
                  key={entry.id}
                  severity={entry.severity}
                  title={entry.title}
                  detail={entry.detail}
                />
              ))
          ) : (
            <AppText variant="caption" tone={colors.textSecondary}>
              No organism or food-resource stress reason is currently present under the implemented
              habitat thresholds.
            </AppText>
          )}
        </Section>
      )}

      <Section eyebrow="RECONCILIATION" title={`${selectedName} population accounting`}>
        {selectedRow ? (
          <>
            <MetricLine label="Beginning population" value={previousSelected ? String(previousSelected.population) : 'Unavailable'} />
            <MetricLine label="Natural births" value={String(selectedRow.births)} />
            <MetricLine label="Manual introductions" value={String(selectedRow.introductions)} />
            <MetricLine label="Natural deaths" value={String(selectedRow.naturalDeaths)} />
            <MetricLine label="Predation deaths" value={String(selectedRow.predationDeaths)} />
            <MetricLine label="Manual removals" value={String(selectedRow.removals)} />
            <MetricLine label="Ending population" value={String(selectedRow.population)} />
            {previousSelected ? (
              <AppText variant="caption" tone={colors.textSecondary}>
                Reconciliation: {previousSelected.population} + {selectedRow.births} births +{' '}
                {selectedRow.introductions} introductions − {selectedRow.naturalDeaths} natural deaths −{' '}
                {selectedRow.predationDeaths} predation − {selectedRow.removals} removals ={' '}
                {previousSelected.population +
                  selectedRow.births +
                  selectedRow.introductions -
                  selectedRow.naturalDeaths -
                  selectedRow.predationDeaths -
                  selectedRow.removals}
                . The recorded ending population is {selectedRow.population}. Differences can arise
                from deaths and births that occurred inside the sampled interval or from
                instrumentation gaps.
              </AppText>
            ) : (
              <AppText variant="caption" tone={colors.textSecondary}>
                A beginning population is unavailable before the first retained sample, so a complete
                reconciliation cannot be claimed for this interval.
              </AppText>
            )}
          </>
        ) : (
          <AppText variant="secondary" tone={colors.textSecondary}>
            No species-level sample exists yet. Total births and deaths will appear after the next
            six-hour observation boundary.
          </AppText>
        )}
      </Section>

      <Section eyebrow="MORTALITY" title="Recorded change across life">
        <View style={styles.statGridSmall}>
          <Stat label="Births" value={String(totals.births)} note="natural" />
          <Stat label="Natural deaths" value={String(totals.naturalDeaths)} note="interval" />
          <Stat label="Predation" value={String(totals.predationDeaths)} note="deaths" />
          <Stat label="Introductions" value={String(totals.introductions)} note="manual" />
          <Stat label="Removals" value={String(totals.removals)} note="manual" />
        </View>
        <AppText variant="caption" tone={colors.textSecondary}>
          Manual introductions are not counted as natural births. Manual vegetation removal is not
          counted as natural mortality. Plant death records can be removed after decomposition, so
          retained records may undercount very old mortality.
        </AppText>
      </Section>

      <Section eyebrow="FOOD WEB" title="Implemented ecological relationships">
        <FoodWebSection
          metrics={data.metrics}
          activity={data.activity}
          onOpenCatalog={onOpenCatalog}
        />
      </Section>

      <Button label="Compare current life with a snapshot" variant="secondary" icon="layers" onPress={onOpenComparison} fullWidth />
    </>
  );
}

function ResourcesSection({
  data,
  range,
  worldId,
}: {
  data: ObservatoryData;
  range: Range;
  worldId: string;
}) {
  const [metric, setMetric] = useState<MetricId>('soilNutrients');
  const [series, setSeries] = useState<SeriesState>(null);
  const definition = getMetricDefinition(metric);
  const seriesKey = `${worldId}:${metric}:${range}`;
  const resourceDimension =
    data.conditions.find((dimension) => dimension.id === 'resources') ?? null;

  useEffect(() => {
    let active = true;
    getObservatorySeries({ worldId, metric, rangeDays: range })
      .then((result) => {
        if (active) {
          setSeries({ key: seriesKey, points: result.points, error: null });
        }
      })
      .catch(() => {
        if (active) {
          setSeries({ key: seriesKey, points: [], error: null });
        }
      });
    return () => {
      active = false;
    };
  }, [metric, range, seriesKey, worldId]);

  const loading = series?.key !== seriesKey;
  const points = series?.key === seriesKey ? series.points : [];

  return (
    <>
      <Section eyebrow="RESOURCES" title="Nutrients, organic matter and food">
        <MetricChips metrics={RESOURCE_METRICS} selected={metric} onSelect={setMetric} />
        {loading ? (
          <View style={styles.chartLoading}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : (
          <TrendChart
            series={[{ id: metric, label: definition.shortLabel, color: metricColor(metric), points }]}
            unit={definition.unit}
            zeroBased={definition.zeroBased}
            height={210}
          />
        )}
        <MetricLine label="Current value" value={`${formatMetricValue(metric, metricValue(data.metrics, metric))} ${definition.unit}`} />
        <HistoryNote data={data} range={range} />
      </Section>

      <Section eyebrow="CURRENT STOCKS" title="Measured resource quantities">
        <MetricLine label="Mean available soil nutrients" value={`${data.metrics.environmental.meanSoilNutrients.toFixed(0)} / 255`} />
        <MetricLine label="Total organic matter" value={`${data.metrics.resources.totalOrganicMatter.toFixed(0)} tile units`} />
        <MetricLine label="Available nectar" value={`${data.metrics.resources.totalNectar.toFixed(0)} tile units`} />
        <MetricLine label="Aquatic food" value={`${data.metrics.resources.totalAquaticFood.toFixed(0)} tile units`} />
        <MetricLine label="Flowering mature plants" value={String(data.metrics.resources.floweringPlants)} />
        <MetricLine label="Aquatic tiles" value={String(data.metrics.resources.aquaticTiles)} />
      </Section>

      <Section eyebrow="INTERPRETATION" title="Associations, not invented causation">
        {data.trends.filter((trend) => trend.metric === 'soilNutrients' || trend.metric === 'organicMatter').map((trend) => (
          <ObservationRow key={trend.id} severity={trend.severity} title={trend.title} detail={trend.detail} />
        ))}
        <AppText variant="secondary" tone={colors.textSecondary}>
          Available nutrients, plant biomass and organic matter are observed together. Without
          recorded per-process flow counters for every uptake and decomposition event, this dashboard
          reports association and the implemented resource rules rather than claiming that a change
          in one value was entirely caused by another.
        </AppText>
        {resourceDimension ? <ConditionRow dimension={resourceDimension} /> : null}
      </Section>
    </>
  );
}

function EventsSection({
  data,
  events,
  filter,
  loading,
  onFilter,
  onClearHistory,
  onLocate,
}: {
  data: ObservatoryData;
  events: AnalyticsEvent[];
  filter: AnalyticsEventCategory | 'all';
  loading: boolean;
  onFilter: (filter: AnalyticsEventCategory | 'all') => void;
  onClearHistory: (archivedOnly: boolean) => void;
  onLocate: (x: number, y: number) => void;
}) {
  const grouped = useMemo(() => {
    const map = new Map<number, AnalyticsEvent[]>();
    for (const event of events) {
      const day = Math.floor(event.tick / TICKS_PER_DAY) + 1;
      const list = map.get(day);
      if (list) {
        list.push(event);
      } else {
        map.set(day, [event]);
      }
    }
    return [...map.entries()].sort((left, right) => right[0] - left[0]);
  }, [events]);

  return (
    <>
      <Section eyebrow="OFFLINE EVOLUTION" title="Catch-up reports">
        {data.reports.length > 0 ? (
          data.reports.map((report) => (
            <View key={report.id} style={styles.reportRow}>
              <View style={styles.reportHead}>
                <AppText variant="secondary" tone={report.status === 'completed' ? colors.accent : colors.sun}>
                  {report.status.toUpperCase()}
                </AppText>
                <AppText variant="caption" tone={colors.textSecondary}>
                  Day {Math.floor(report.startTick / TICKS_PER_DAY) + 1} → Day{' '}
                  {Math.floor(report.endTick / TICKS_PER_DAY) + 1}
                </AppText>
              </View>
              <AppText variant="secondary">{report.summary}</AppText>
              <AppText variant="caption" tone={colors.textDisabled}>
                {report.simulatedTicks} simulated steps · {formatDuration(report.realElapsedMs)} away ·{' '}
                {formatDuration(report.eligibleElapsedMs)} eligible
              </AppText>
            </View>
          ))
        ) : (
          <AppText variant="secondary" tone={colors.textSecondary}>
            No offline evolution report has been recorded for this world.
          </AppText>
        )}
      </Section>

      <Section eyebrow="EVENT TIMELINE" title="Recorded ecological events">
        <View style={styles.filterRow}>
          {EVENT_FILTERS.map((entry) => {
            const selected = entry.value === filter;
            return (
              <Pressable
                key={entry.value}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => onFilter(entry.value)}
                style={[styles.filterChip, selected && styles.filterChipSelected]}
              >
                <AppText variant="caption" tone={selected ? colors.sun : colors.textSecondary}>
                  {entry.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        {loading ? (
          <View style={styles.chartLoading}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : grouped.length > 0 ? (
          grouped.map(([day, dayEvents]) => (
            <View key={`day-${day}`} style={styles.eventDay}>
              <AppText variant="caption" tone={colors.sun}>
                DAY {day}
              </AppText>
              {dayEvents.map((event) => (
                <EventRow
                  key={event.id}
                  event={event}
                  onLocate={
                    event.x !== null && event.y !== null
                      ? () => onLocate(event.x as number, event.y as number)
                      : undefined
                  }
                />
              ))}
            </View>
          ))
        ) : (
          <AppText variant="secondary" tone={colors.textSecondary}>
            No events match this filter in the current history segment. Events are only shown when
            the application actually recorded them.
          </AppText>
        )}
        <AppText variant="caption" tone={colors.textSecondary}>
          Events are stored at six-hour observation boundaries and grouped from actual simulation
          counters. Old observations are removed by the 365-day event retention window.
        </AppText>
      </Section>

      <Section eyebrow="HISTORY SEGMENTS" title="Timeline continuity">
        {data.segments.length > 0 ? (
          data.segments.map((segment) => (
            <MetricLine
              key={segment.id}
              label={
                segment.isActive
                  ? 'Active segment'
                  : segment.reason === 'snapshot_restore'
                    ? 'Archived after snapshot restore'
                    : 'Archived segment'
              }
              value={`start tick ${segment.startTick}${segment.endTick !== null ? ` → ${segment.endTick}` : ''}`}
            />
          ))
        ) : (
          <AppText variant="secondary" tone={colors.textSecondary}>
            No history segment exists yet. A segment begins with the first recorded observation.
          </AppText>
        )}
        <AppText variant="caption" tone={colors.textSecondary}>
          Restoring a snapshot starts a new segment. The Observatory shows the active segment by
          default so observations before and after backwards time are not joined into a misleading
          line.
        </AppText>
      </Section>

      <Section eyebrow="STORAGE" title="Observation history controls">
        <MetricLine label="Estimated observation storage" value={formatBytes(data.usage.estimatedBytes)} />
        <MetricLine label="Samples" value={String(data.usage.samples)} />
        <MetricLine label="Events" value={String(data.usage.events)} />
        <View style={styles.buttonRow}>
          <Button label="Clear archived timelines" variant="secondary" onPress={() => onClearHistory(true)} />
          <Button label="Clear world observations" variant="destructive" onPress={() => onClearHistory(false)} />
        </View>
        <AppText variant="caption" tone={colors.textSecondary}>
          Clearing observations never deletes the world, terrain, vegetation, organisms, manual
          snapshots, or changes the simulation clock.
        </AppText>
      </Section>
    </>
  );
}

function Section({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <SectionHeading eyebrow={eyebrow} title={title} description={description} />
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function MetricChips({
  metrics,
  selected,
  onSelect,
}: {
  metrics: MetricId[];
  selected: MetricId;
  onSelect: (metric: MetricId) => void;
}) {
  return (
    <View style={styles.metricChips}>
      {metrics.map((metric) => {
        const definition = getMetricDefinition(metric);
        const active = metric === selected;
        return (
          <Pressable
            key={metric}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(metric)}
            style={[styles.metricChip, active && styles.metricChipSelected]}
          >
            <AppText variant="caption" tone={active ? colors.sun : colors.textSecondary}>
              {definition.shortLabel}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function SpeciesChips({
  kind,
  selected,
  onSelect,
  populations,
}: {
  kind: 'vegetation' | 'organism';
  selected: string;
  onSelect: (id: string) => void;
  populations: Partial<Record<string, number>>;
}) {
  const definitions = kind === 'vegetation' ? SPECIES_LIST : ORGANISM_SPECIES_LIST;
  return (
    <View style={styles.speciesChips}>
      {definitions.map((definition) => {
        const active = definition.id === selected;
        const population = populations[definition.id] ?? 0;
        return (
          <Pressable
            key={definition.id}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(definition.id)}
            style={[styles.speciesChip, active && styles.speciesChipSelected]}
          >
            <View style={[styles.speciesDot, { backgroundColor: definition.visual.color }]} />
            <View>
              <AppText variant="caption" tone={active ? colors.textPrimary : colors.textSecondary}>
                {definition.name}
              </AppText>
              <AppText variant="caption" tone={population > 0 ? colors.textSecondary : colors.textDisabled}>
                {population} living
              </AppText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function HistoryNote({ data, range }: { data: ObservatoryData; range: Range }) {
  const requested = range === 'all' ? null : range;
  const available = data.availableDays;
  if (data.sampleCount === 0) {
    return (
      <AppText variant="caption" tone={colors.sun}>
        No historical samples are available yet. History begins at the first six-hour observation
        boundary; earlier phases are not fabricated.
      </AppText>
    );
  }
  if (data.truncated) {
    return (
      <AppText variant="caption" tone={colors.sun}>
        Only {available.toFixed(1)} simulated days of retained history are available for this
        request. The chart does not interpolate the missing earlier period.
      </AppText>
    );
  }
  if (requested !== null && available < requested) {
    return (
      <AppText variant="caption" tone={colors.textSecondary}>
        Requested {requested} days; {available.toFixed(1)} days are actually recorded.
      </AppText>
    );
  }
  return (
    <AppText variant="caption" tone={colors.textSecondary}>
      {range === 'all'
        ? 'All retained history in the active segment.'
        : `Showing the last ${requested} simulated days of the active segment.`}
    </AppText>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.stat}>
      <AppText variant="caption" tone={colors.textSecondary}>
        {label}
      </AppText>
      <AppText variant="heading">{value}</AppText>
      {note ? (
        <AppText variant="caption" tone={colors.textDisabled}>
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

function MetricLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metricLine}>
      <AppText variant="secondary" tone={colors.textSecondary} style={styles.metricLineLabel}>
        {label}
      </AppText>
      <AppText variant="secondary" style={styles.metricLineValue}>
        {value}
      </AppText>
    </View>
  );
}

function ConditionRow({ dimension }: { dimension: ObservatoryData['conditions'][number] }) {
  return (
    <View style={styles.conditionRow}>
      <View style={styles.conditionHead}>
        <AppText variant="secondary">{dimension.label}</AppText>
        <AppText variant="caption" tone={conditionColor(dimension.status)}>
          {dimension.status === 'not_applicable'
            ? 'Not applicable'
            : dimension.status === 'neutral'
              ? 'Observed'
              : dimension.status === 'stress'
                ? 'Stress'
                : dimension.status === 'watch'
                  ? 'Watch'
                  : 'Within range'}
        </AppText>
      </View>
      <AppText variant="caption" tone={colors.textSecondary}>
        {dimension.summary}
      </AppText>
    </View>
  );
}

function ObservationRow({
  severity,
  title,
  detail,
  action,
  actionLabel,
}: {
  severity: 'informational' | 'emerging' | 'significant' | 'critical';
  title: string;
  detail: string;
  action?: () => void;
  actionLabel?: string;
}) {
  return (
    <View style={styles.observationRow}>
      <View style={styles.observationHead}>
        <View style={[styles.severityDot, { backgroundColor: severityColor(severity) }]} />
        <AppText variant="secondary" style={styles.observationTitle}>
          {title}
        </AppText>
      </View>
      <AppText variant="caption" tone={colors.textSecondary}>
        {detail}
      </AppText>
      {action ? (
        <AppText variant="caption" tone={colors.accent} onPress={action}>
          {actionLabel ?? 'Inspect'}
        </AppText>
      ) : null}
    </View>
  );
}

function EventRow({ event, onLocate }: { event: AnalyticsEvent; onLocate?: () => void }) {
  const speciesName = event.speciesId
    ? getOrganismSpeciesOrNull(event.speciesId)?.name ??
      getPlantSpeciesOrNull(event.speciesId)?.name ??
      event.speciesId
    : null;
  const detail = event.detail ? ` (${event.detail})` : '';
  return (
    <View style={styles.eventRow}>
      <View style={styles.eventTime}>
        <AppText variant="caption" tone={colors.textDisabled}>
          {formatEventTime(event.tick)}
        </AppText>
      </View>
      <View style={styles.eventCopy}>
        <AppText variant="secondary">
          {event.count > 1 ? `${event.count} ` : ''}
          {eventLabel(event.kind)}
          {speciesName ? ` · ${speciesName}` : ''}
          {detail}
        </AppText>
        <AppText variant="caption" tone={colors.textDisabled}>
          {event.category} · recorded
        </AppText>
        {onLocate ? (
          <AppText variant="caption" tone={colors.accent} onPress={onLocate}>
            Locate last recorded area in Studio
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.choice, selected && styles.choiceSelected]}
    >
      <AppText variant="secondary" tone={selected ? colors.textPrimary : colors.textSecondary}>
        {label}
      </AppText>
    </Pressable>
  );
}

function summarizePoints(points: SeriesPoint[]): { min: number; max: number; mean: number } | null {
  if (points.length === 0) {
    return null;
  }
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  for (const point of points) {
    if (!Number.isFinite(point.value)) {
      continue;
    }
    min = Math.min(min, point.value);
    max = Math.max(max, point.value);
    sum += point.value;
    count += 1;
  }
  return count === 0 ? null : { min, max, mean: sum / count };
}

function getOrganismSpeciesOrNull(id: string) {
  return ORGANISM_SPECIES_LIST.find((species) => species.id === id) ?? null;
}

function getPlantSpeciesOrNull(id: string) {
  return SPECIES_LIST.find((species) => species.id === id) ?? null;
}

function eventLabel(kind: AnalyticsEvent['kind']): string {
  const labels: Record<AnalyticsEvent['kind'], string> = {
    plant_birth: 'plants reproduced',
    plant_death: 'plant deaths recorded',
    plant_introduced: 'plants introduced',
    plant_removed: 'plants removed by you',
    organism_birth: 'organisms born',
    organism_death: 'organism deaths',
    organism_introduced: 'organisms introduced',
    organism_removed: 'organisms removed by you',
    predation: 'predation events',
    pollination: 'pollination visits',
    vegetation_damage: 'grazing events',
    species_extinct: 'local species extinction',
    rain_change: 'rainfall changed',
    weather_change: 'weather changed',
    season_change: 'season changed',
    environmental_event_started: 'environmental event started',
    environmental_event_ended: 'environmental event ended',
    temperature_change: 'ambient temperature changed',
    snapshot_created: 'snapshot created',
    snapshot_restored: 'snapshot restored',
    offline_completed: 'offline evolution completed',
    offline_interrupted: 'offline evolution interrupted',
    offline_skipped: 'offline evolution skipped',
    history_purged: 'history cleared',
  };
  return labels[kind] ?? kind.replace(/_/g, ' ');
}

function overlayFor(
  overlay: ObservatoryData['stress'][number]['overlay'] | undefined,
): TerrainOverlayId | undefined {
  if (overlay === 'vegetation_health') {
    return 'health';
  }
  return overlay;
}

function severityColor(severity: 'informational' | 'emerging' | 'significant' | 'critical'): string {
  if (severity === 'critical') {
    return colors.danger;
  }
  if (severity === 'significant') {
    return colors.sun;
  }
  if (severity === 'emerging') {
    return colors.water;
  }
  return colors.textDisabled;
}

function conditionColor(status: string): string {
  if (status === 'stress') {
    return colors.sun;
  }
  if (status === 'watch') {
    return colors.water;
  }
  if (status === 'good') {
    return colors.accent;
  }
  return colors.textSecondary;
}

function stageColor(stage: (typeof VEGETATION_STAGES)[number]): string {
  if (stage === 'seed' || stage === 'sprout') {
    return colors.sun;
  }
  if (stage === 'juvenile') {
    return colors.accent;
  }
  if (stage === 'aging') {
    return colors.earth;
  }
  return colors.textDisabled;
}

function metricColor(metric: MetricId): string {
  if (metric === 'temperature') {
    return colors.sun;
  }
  if (metric === 'humidity' || metric === 'rainfall' || metric === 'waterCoverage' || metric === 'waterLevel') {
    return colors.water;
  }
  if (metric === 'soilMoisture' || metric === 'soilNutrients' || metric === 'organicMatter') {
    return colors.earth;
  }
  if (metric === 'nectar' || metric === 'aquaticFood') {
    return colors.accent;
  }
  return colors.accent;
}

function formatMetricValue(metric: MetricId, value: number): string {
  if (!Number.isFinite(value)) {
    return 'N/A';
  }
  const definition = getMetricDefinition(metric);
  if (definition.id === 'temperature') {
    return value.toFixed(1);
  }
  if (Math.abs(value) >= 100) {
    return value.toFixed(0);
  }
  return value.toFixed(1);
}

function formatCount(value: number): string {
  return Number.isFinite(value) ? String(Math.max(0, Math.round(value))) : '0';
}

function formatPercent(value: number | null): string {
  return value === null || !Number.isFinite(value) ? 'N/A' : `${value.toFixed(0)}%`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${Math.max(0, Math.round(bytes))} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}

function formatEventTime(tick: number): string {
  const hour = Math.floor((tick % TICKS_PER_DAY) / TICKS_PER_HOUR);
  return `${String(hour).padStart(2, '0')}:00`;
}

function rangeLabel(range: Range): string {
  return range === 'all' ? 'all retained' : `${range}-day`;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  tabStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingBottom: spacing.sm,
  },
  tab: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
  },
  tabSelected: {
    backgroundColor: colors.selected,
  },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  rangeChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  rangeChip: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  rangeChipSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  worldSummary: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  worldSummaryCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  statGridSmall: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  stat: {
    width: '50%',
    paddingVertical: spacing.sm,
    gap: 1,
  },
  section: {
    gap: spacing.md,
    paddingTop: spacing.sm,
  },
  sectionBody: {
    gap: spacing.sm,
  },
  metricLine: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  metricLineLabel: {
    flex: 1,
  },
  metricLineValue: {
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  conditionRow: {
    gap: 2,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  conditionHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  observationRow: {
    gap: spacing.xxs,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  observationHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  severityDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 6,
  },
  observationTitle: {
    flex: 1,
  },
  metricChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  metricChip: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  metricChipSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  kindRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  choice: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  choiceSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  speciesChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  speciesChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  speciesChipSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  speciesDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  chartLoading: {
    height: 210,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  filterChip: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  filterChipSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  eventDay: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
  },
  eventRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  eventTime: {
    width: 42,
    paddingTop: 1,
  },
  eventCopy: {
    flex: 1,
    gap: 1,
  },
  reportRow: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  reportHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  emptyPanel: {
    gap: spacing.md,
    paddingVertical: spacing.huge,
  },
});
