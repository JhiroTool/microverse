import type { MetricId } from '@/domain/analytics/types';
import type { OrganismSpeciesId } from '@/domain/organisms/types';
import type { VegetationSpeciesId } from '@/domain/vegetation/types';

export type ObservationSeverity = 'informational' | 'emerging' | 'significant' | 'critical';

export type ConditionStatus = 'good' | 'watch' | 'stress' | 'neutral' | 'not_applicable';

export interface StressObservation {
  id: string;
  severity: ObservationSeverity;
  category: 'vegetation' | 'organisms' | 'water' | 'nutrients' | 'resources' | 'biodiversity';
  title: string;
  detail: string;
  affectedCount: number;
  affectedSpecies: (VegetationSpeciesId | OrganismSpeciesId)[];
  metric?: MetricId;
  x?: number;
  y?: number;
  overlay?: 'moisture' | 'water' | 'nutrients' | 'vegetation_health' | 'habitat';
}

export interface TrendObservation {
  id: string;
  severity: ObservationSeverity;
  title: string;
  detail: string;
  metric?: MetricId;
}

export interface ConditionDimension {
  id: 'resources' | 'vegetation' | 'organisms' | 'biodiversity' | 'environment';
  label: string;
  status: ConditionStatus;
  summary: string;
  details: string[];
}

export type FoodWebNodeKind = 'resource' | 'vegetation' | 'organism';

export type FoodWebRelationship =
  | 'provides'
  | 'consumes'
  | 'pollinates'
  | 'decomposes'
  | 'recycles'
  | 'habitat'
  | 'produces';

export interface FoodWebNode {
  id: string;
  label: string;
  kind: FoodWebNodeKind;
  role: string;
  present: boolean;
  population: number | null;
  valueLabel: string;
  color: string;
}

export interface FoodWebEdge {
  id: string;
  from: string;
  to: string;
  relationship: FoodWebRelationship;
  label: string;
  activity: number | null;
}

export interface FoodWebGraph {
  nodes: FoodWebNode[];
  edges: FoodWebEdge[];
  columns: {
    resources: string[];
    vegetation: string[];
    organisms: string[];
  };
}

export interface RelationshipActivity {
  pollination: number;
  predation: number;
  vegetationDamage: number;
}

export interface ComparisonMetric {
  id: string;
  label: string;
  unit: string;
  current: number | null;
  baseline: number | null;
  delta: number | null;
  percentChange: number | null;
}

export interface SnapshotComparison {
  currentTick: number;
  baselineTick: number;
  currentDay: number;
  baselineDay: number;
  metrics: ComparisonMetric[];
}
