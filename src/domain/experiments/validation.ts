import { isMetricId } from '@/domain/analytics/types';
import {
  MAX_EXPERIMENT_TICKS,
  MAX_INTERVENTIONS_PER_SCENARIO,
  MAX_SCENARIOS,
  MAX_TREATMENTS,
  isExperimentMode,
  isScenarioCategory,
  type ExperimentDraft,
  type ScenarioDefinition,
} from './types';
import { validateVariableValue } from './variables';

export interface ExperimentValidation {
  ok: boolean;
  issues: { field: string; message: string }[];
}

const NAME_MAX = 80;
const QUESTION_MAX = 500;
const HYPOTHESIS_MAX = 1000;
const DESCRIPTION_MAX = 1000;

export function validateExperimentDraft(draft: ExperimentDraft): ExperimentValidation {
  const issues: ExperimentValidation['issues'] = [];
  const name = draft.name.trim();
  if (name.length === 0) {
    issues.push({ field: 'name', message: 'Give this experiment a name.' });
  } else if (name.length > NAME_MAX) {
    issues.push({ field: 'name', message: `Experiment names are limited to ${NAME_MAX} characters.` });
  }
  if (draft.description.length > DESCRIPTION_MAX) {
    issues.push({ field: 'description', message: 'The description is too long.' });
  }
  if (draft.question.trim().length === 0) {
    issues.push({ field: 'question', message: 'Write the research question you want to investigate.' });
  } else if (draft.question.length > QUESTION_MAX) {
    issues.push({ field: 'question', message: 'The research question is too long.' });
  }
  if (draft.hypothesis.length > HYPOTHESIS_MAX) {
    issues.push({ field: 'hypothesis', message: 'The hypothesis is too long.' });
  }
  if (!isExperimentMode(draft.mode)) {
    issues.push({ field: 'mode', message: 'Choose a supported experiment mode.' });
  }
  if (!draft.sourceWorldId) {
    issues.push({ field: 'sourceWorldId', message: 'Choose a source world.' });
  }
  if (!Number.isInteger(draft.plannedTicks) || draft.plannedTicks < 144 || draft.plannedTicks > MAX_EXPERIMENT_TICKS) {
    issues.push({ field: 'plannedTicks', message: 'Choose a supported experiment duration.' });
  }
  if (
    !Number.isInteger(draft.measurementIntervalTicks) ||
    draft.measurementIntervalTicks < 36 ||
    draft.measurementIntervalTicks > 144
  ) {
    issues.push({ field: 'measurementIntervalTicks', message: 'Choose a measurement interval of 6 hours to 1 day.' });
  }
  if (draft.outcomeMetrics.length === 0 || draft.outcomeMetrics.some((metric) => !isMetricId(metric))) {
    issues.push({ field: 'outcomeMetrics', message: 'Choose at least one supported outcome metric.' });
  }
  if (draft.scenarios.length < 2) {
    issues.push({ field: 'scenarios', message: 'Add a control and at least one treatment scenario.' });
  }
  if (draft.scenarios.length > MAX_SCENARIOS) {
    issues.push({ field: 'scenarios', message: `Experiments support up to ${MAX_SCENARIOS} scenarios.` });
  }
  const controls = draft.scenarios.filter((scenario) => scenario.category === 'control');
  const treatments = draft.scenarios.filter((scenario) => scenario.category === 'treatment');
  if (controls.length !== 1) {
    issues.push({ field: 'scenarios', message: 'A controlled experiment needs exactly one control scenario.' });
  }
  if (treatments.length < 1 || treatments.length > MAX_TREATMENTS) {
    issues.push({
      field: 'scenarios',
      message: `Add between 1 and ${MAX_TREATMENTS} treatment scenarios.`,
    });
  }
  const scenarioIds = new Set<string>();
  for (const scenario of draft.scenarios) {
    const issue = validateScenario(scenario, draft.plannedTicks);
    if (issue) {
      issues.push({ field: 'scenarios', message: issue });
    }
    if (scenarioIds.has(scenario.id)) {
      issues.push({ field: 'scenarios', message: 'Scenario identifiers must be unique.' });
    }
    scenarioIds.add(scenario.id);
  }
  if (draft.mode === 'controlled') {
    for (const treatment of treatments) {
      if (treatment.variables.length === 0) {
        issues.push({
          field: 'scenarios',
          message: `Treatment “${treatment.name}” has no modified variable.`,
        });
      }
    }
  }
  return { ok: issues.length === 0, issues };
}

function validateScenario(scenario: ScenarioDefinition, plannedTicks: number): string | null {
  if (!isScenarioCategory(scenario.category)) {
    return 'Each scenario needs a supported category.';
  }
  if (scenario.name.trim().length === 0) {
    return 'Each scenario needs a name.';
  }
  if (scenario.name.length > 60) {
    return 'Scenario names are limited to 60 characters.';
  }
  if (scenario.interventions.length > MAX_INTERVENTIONS_PER_SCENARIO) {
    return `Each scenario supports up to ${MAX_INTERVENTIONS_PER_SCENARIO} scheduled interventions.`;
  }
  const ids = new Set<string>();
  const variableIds = new Set<string>();
  for (const variable of scenario.variables) {
    const issue = validateVariableValue(variable);
    if (issue) {
      return issue;
    }
    if (variableIds.has(variable.variableId)) {
      return 'A scenario cannot set the same variable more than once.';
    }
    variableIds.add(variable.variableId);
  }
  for (const intervention of scenario.interventions) {
    if (ids.has(intervention.id)) {
      return 'Intervention identifiers must be unique within a scenario.';
    }
    ids.add(intervention.id);
    if (!Number.isInteger(intervention.tick) || intervention.tick < 0 || intervention.tick > plannedTicks) {
      return 'An intervention tick is outside the planned experiment duration.';
    }
    if (!intervention.command || typeof intervention.command.type !== 'string') {
      return 'An intervention has no supported command.';
    }
  }
  return null;
}
