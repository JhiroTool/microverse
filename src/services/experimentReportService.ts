import { getMetricDefinition } from '@/domain/analytics/types';
import {
  EXPERIMENT_STATUS_LABELS,
  type ExperimentRecord,
  type ScenarioRecord,
} from '@/domain/experiments/types';
import {
  buildComparisonRows,
  formatPercent,
  formatSigned,
} from '@/engine/experiments/comparison';
import { shareTextFile } from './archiveFileService';

export const EXPERIMENT_REPORT_MAX_CHARS = 4 * 1024 * 1024;

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function reportName(experiment: ExperimentRecord, extension: string): string {
  const base = experiment.name
    .replace(/[^a-zA-Z0-9._ -]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return `${base || 'experiment'}-report.${extension}`;
}

export function buildExperimentCsvReport(
  experiment: ExperimentRecord,
  scenarios: readonly ScenarioRecord[],
): string {
  const rows = buildComparisonRows(experiment, scenarios);
  const lines: string[] = [];
  lines.push(`# Microverse experiment report`);
  lines.push(`# Experiment,${csvCell(experiment.name)}`);
  lines.push(`# Question,${csvCell(experiment.question)}`);
  lines.push(`# Hypothesis,${csvCell(experiment.hypothesis)}`);
  lines.push(`# Status,${csvCell(EXPERIMENT_STATUS_LABELS[experiment.status])}`);
  lines.push(`# Planned days,${Math.round(experiment.plannedTicks / 144)}`);
  lines.push(`# Measurement interval (ticks),${experiment.measurementIntervalTicks}`);
  lines.push(`# Weather policy,${csvCell(experiment.weatherPolicy)}`);
  lines.push(`# Baseline tick,${experiment.baselineTick}`);
  lines.push(`# Baseline digest,${csvCell(experiment.baselineDigest)}`);
  for (const [key, value] of Object.entries(experiment.notes)) {
    if (typeof value === 'string' && value.trim().length > 0) {
      lines.push(`# Note ${csvCell(key)},${csvCell(value.trim())}`);
    }
  }
  lines.push('');
  lines.push(
    [
      'metric',
      'unit',
      ...scenarios.map((scenario) => scenario.name),
      'control_difference',
      'percentage_difference',
    ]
      .map(csvCell)
      .join(','),
  );
  for (const row of rows) {
    lines.push(
      [
        row.label,
        row.unit,
        ...row.values.map((value) =>
          value.value === null ? '' : Number(value.value.toFixed(3)),
        ),
        row.controlDifference === null ? '' : Number(row.controlDifference.toFixed(3)),
        row.percentageDifference === null ? '' : Number(row.percentageDifference.toFixed(2)),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  lines.push('');
  lines.push(
    ['scenario', 'category', 'status', 'completed_ticks', 'target_ticks', 'births', 'deaths', 'plant_deaths', 'extinctions']
      .map(csvCell)
      .join(','),
  );
  for (const scenario of scenarios) {
    lines.push(
      [
        scenario.name,
        scenario.category,
        scenario.status,
        scenario.completedTicks,
        scenario.targetTicks,
        scenario.eventTotals.organismBirths,
        scenario.eventTotals.organismDeaths,
        scenario.eventTotals.plantDeaths,
        scenario.eventTotals.speciesExtinctions,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  const text = lines.join('\r\n');
  if (text.length > EXPERIMENT_REPORT_MAX_CHARS) {
    throw new Error('This experiment report is too large to export.');
  }
  return text;
}

export function buildExperimentJsonReport(
  experiment: ExperimentRecord,
  scenarios: readonly ScenarioRecord[],
): string {
  const payload = {
    format: 'microverse-experiment-report',
    version: 1,
    exportedAt: new Date().toISOString(),
    experiment: {
      name: experiment.name,
      description: experiment.description,
      question: experiment.question,
      hypothesis: experiment.hypothesis,
      mode: experiment.mode,
      status: EXPERIMENT_STATUS_LABELS[experiment.status],
      plannedDays: Math.round(experiment.plannedTicks / 144),
      measurementIntervalTicks: experiment.measurementIntervalTicks,
      weatherPolicy: experiment.weatherPolicy,
      eventFrequency: experiment.eventFrequency,
      baselineTick: experiment.baselineTick,
      baselineDigest: experiment.baselineDigest,
      biomeId: experiment.biomeId,
      notes: experiment.notes,
    },
    comparison: buildComparisonRows(experiment, scenarios).map((row) => {
      const definition = getMetricDefinition(row.metricId);
      return {
        metric: row.metricId,
        label: row.label,
        unit: row.unit,
        description: definition.description,
        values: row.values.map((value) => ({
          scenario: value.scenarioName,
          value: value.value,
        })),
        controlDifference: row.controlDifference,
        percentageDifference: row.percentageDifference,
      };
    }),
    scenarios: scenarios.map((scenario) => ({
      name: scenario.name,
      category: scenario.category,
      description: scenario.description,
      status: scenario.status,
      completedTicks: scenario.completedTicks,
      targetTicks: scenario.targetTicks,
      variables: scenario.variables,
      interventions: scenario.interventions.map((intervention) => ({
        tick: intervention.tick,
        command: intervention.command.type,
        status: intervention.status,
        outcome: intervention.outcome,
      })),
      eventTotals: scenario.eventTotals,
      initialMetrics: scenario.initialMetrics,
      postInterventionMetrics: scenario.postInterventionMetrics,
      finalMetrics: scenario.finalMetrics,
      samples: scenario.samples,
      error: scenario.error,
    })),
  };
  const text = JSON.stringify(payload, null, 2);
  if (text.length > EXPERIMENT_REPORT_MAX_CHARS) {
    throw new Error('This experiment report is too large to export.');
  }
  return text;
}

export function summarizeDifferences(
  experiment: ExperimentRecord,
  scenarios: readonly ScenarioRecord[],
): string {
  const rows = buildComparisonRows(experiment, scenarios);
  if (rows.length === 0) {
    return 'No outcome metrics were selected.';
  }
  return rows
    .map(
      (row) =>
        `${row.label}: ${row.controlDifference === null ? 'no comparison' : `${formatSigned(row.controlDifference)} ${row.unit} (${formatPercent(row.percentageDifference)})`}`,
    )
    .join('\n');
}

export async function shareExperimentReport(
  experiment: ExperimentRecord,
  scenarios: readonly ScenarioRecord[],
  format: 'csv' | 'json',
): Promise<string> {
  const text =
    format === 'csv'
      ? buildExperimentCsvReport(experiment, scenarios)
      : buildExperimentJsonReport(experiment, scenarios);
  return shareTextFile(text, reportName(experiment, format), format);
}
