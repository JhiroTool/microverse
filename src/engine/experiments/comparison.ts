import {
  getMetricDefinition,
  type MetricId,
} from '@/domain/analytics/types';
import type {
  ExperimentComparisonRow,
  ExperimentRecord,
  ScenarioRecord,
} from '@/domain/experiments/types';
import { metricValue } from '@/engine/analytics/metrics';

export function scenarioMetric(scenario: ScenarioRecord, metric: MetricId): number | null {
  if (!scenario.finalMetrics) {
    return null;
  }
  const value = metricValue(scenario.finalMetrics, metric);
  return Number.isFinite(value) ? value : null;
}

export function buildComparisonRows(
  experiment: ExperimentRecord,
  scenarios: readonly ScenarioRecord[],
): ExperimentComparisonRow[] {
  const control = scenarios.find((scenario) => scenario.category === 'control') ?? null;
  return experiment.outcomeMetrics.map((metricId) => {
    const definition = getMetricDefinition(metricId);
    const values = scenarios.map((scenario) => ({
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      value: scenarioMetric(scenario, metricId),
    }));
    const controlValue =
      control && control.finalMetrics ? scenarioMetric(control, metricId) : null;
    const treatmentValue =
      values.find((entry) => entry.scenarioId !== control?.id && entry.value !== null)?.value ?? null;
    const difference =
      controlValue !== null && treatmentValue !== null
        ? treatmentValue - controlValue
        : null;
    const percentage =
      controlValue !== null && treatmentValue !== null && controlValue !== 0
        ? ((treatmentValue - controlValue) / controlValue) * 100
        : null;
    return {
      metricId,
      label: definition.label,
      unit: definition.unit,
      values,
      controlDifference: difference,
      percentageDifference: percentage,
    };
  });
}

export function formatSigned(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
}

export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}
