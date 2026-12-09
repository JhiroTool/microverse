import { getSpecies } from '@/domain/vegetation/species';
import type { VegetationState } from '@/domain/vegetation/types';

/**
 * Local shade.
 *
 * Mature shading plants darken a bounded neighbourhood. This is a gameplay
 * approximation, not a physical light simulation. The plane is rebuilt only on
 * structural changes (planting, removal, death, stage transitions), never per
 * frame.
 */
export function rebuildShade(state: VegetationState): void {
  state.shade.fill(0);

  for (const entity of state.entities) {
    if (entity.dead) {
      continue;
    }
    const species = getSpecies(entity.speciesId);
    const { radius, strength } = species.shade;
    if (radius <= 0 || strength <= 0 || entity.growth < species.matureGrowth) {
      continue;
    }

    const biomassShare = Math.min(1, entity.biomass / species.maxBiomass);
    const centre = Math.round(strength * (0.55 + 0.45 * biomassShare) * 255);

    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        const x = entity.x + dx;
        const y = entity.y + dy;
        if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
          continue;
        }
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        const attenuation = 1 - distance / (radius + 1);
        const value = Math.round(centre * attenuation);
        const index = y * state.width + x;
        if (value > (state.shade[index] ?? 0)) {
          state.shade[index] = Math.min(255, value);
        }
      }
    }
  }
}

export function shadeFractionAt(state: VegetationState, index: number): number {
  return (state.shade[index] ?? 0) / 255;
}
