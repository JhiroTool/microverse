import type { SpeciesDefinition } from './species';
import {
  VEGETATION_STAGE_LABELS,
  type VegetationStage,
  type VegetationStressReason,
} from './types';
import { VEGETATION_STRESS_LABELS } from './types';

/**
 * Lifecycle progression.
 *
 * Stages are derived from growth and biological age; no animation or UI event
 * can advance them. Dead is terminal until decomposition removes the record.
 */

export function stageForGrowth(
  growth: number,
  ageTicks: number,
  species: SpeciesDefinition,
): VegetationStage {
  if (growth < 0.03) {
    return 'seed';
  }
  if (growth < 0.25) {
    return 'sprout';
  }
  if (growth < species.matureGrowth) {
    return 'juvenile';
  }
  if (ageTicks >= species.maxLifespanTicks * species.agingAgeFraction) {
    return 'aging';
  }
  return 'mature';
}

export function isReproductiveStage(stage: VegetationStage): boolean {
  return stage === 'mature' || stage === 'aging';
}

export function biomassFor(species: SpeciesDefinition, growth: number): number {
  return Math.round(Math.max(0, Math.min(1, growth)) * species.maxBiomass);
}

export function stageLabel(stage: VegetationStage): string {
  return VEGETATION_STAGE_LABELS[stage];
}

export function stressLabels(reasons: readonly VegetationStressReason[]): string {
  if (reasons.length === 0) {
    return 'No environmental stress';
  }
  return reasons.map((reason) => VEGETATION_STRESS_LABELS[reason]).join(' · ');
}

/** Explicit reasons ordered by how limiting they are for the plant. */
export function primaryStress(reasons: readonly VegetationStressReason[]): string {
  const first = reasons[0];
  return first ? VEGETATION_STRESS_LABELS[first] : 'No environmental stress';
}
