import { describe, expect, it } from 'vitest';

import { buildFoodWeb, relationshipActivityNote } from '@/engine/analytics/foodWeb';
import { makeMetrics } from '../helpers/analyticsFixtures';

describe('ecological food web', () => {
  const metrics = makeMetrics({
    vegetation: {
      living: 8,
      deadRecords: 0,
      coveragePct: 20,
      speciesRichness: 2,
      averageHealthPct: 80,
      totalBiomass: 20,
      mature: 4,
      stressed: 0,
      populations: { grass: 5, wildflower: 3 },
    },
    organisms: {
      living: 5,
      speciesRichness: 2,
      averageHealthPct: 80,
      averageEnergyPct: 70,
      averageHungerPct: 20,
      criticallyHungry: 0,
      stressed: 0,
      immature: 1,
      populations: { bee: 3, earthworm: 2 },
    },
  });

  it('builds deterministic nodes and only valid edges from species definitions', () => {
    const first = buildFoodWeb(metrics, false);
    const second = buildFoodWeb(metrics, false);
    expect(first).toEqual(second);

    const nodeIds = new Set(first.nodes.map((node) => node.id));
    expect(nodeIds.has('plant:wildflower')).toBe(true);
    expect(nodeIds.has('organism:bee')).toBe(true);
    expect(nodeIds.has('resource:nectar')).toBe(true);
    expect(nodeIds.has('plant:fern')).toBe(false);
    expect(first.edges.length).toBeGreaterThan(0);
    for (const edge of first.edges) {
      expect(nodeIds.has(edge.from)).toBe(true);
      expect(nodeIds.has(edge.to)).toBe(true);
      expect(edge.activity).toBeNull();
    }
  });

  it('distinguishes pollination, consumption and habitat relationships', () => {
    const graph = buildFoodWeb(metrics, false);
    expect(
      graph.edges.find(
        (edge) =>
          edge.from === 'organism:bee' &&
          edge.to === 'plant:wildflower' &&
          edge.relationship === 'pollinates',
      ),
    ).toBeDefined();
    expect(
      graph.edges.find(
        (edge) => edge.from === 'resource:nectar' && edge.to === 'organism:bee' && edge.relationship === 'consumes',
      ),
    ).toBeDefined();
    expect(
      graph.edges.find(
        (edge) => edge.from === 'resource:water' && edge.to === 'organism:frog' && edge.relationship === 'habitat',
      ),
    ).toBeUndefined();
  });

  it('can show absent species only as clearly marked reference nodes', () => {
    const graph = buildFoodWeb(metrics, true);
    const fern = graph.nodes.find((node) => node.id === 'plant:fern');
    expect(fern).toMatchObject({ present: false, population: 0, valueLabel: 'Absent' });
    expect(graph.columns.vegetation).toContain('plant:fern');
  });

  it('reports only recorded activity and otherwise states none was recorded', () => {
    expect(relationshipActivityNote({ pollination: 0, predation: 0, vegetationDamage: 0 })).toBe(
      'No relationship activity was recorded in the latest sample interval.',
    );
    expect(relationshipActivityNote({ pollination: 2, predation: 1, vegetationDamage: 3 })).toBe(
      'Recent recorded activity: 2 pollination visits · 1 predation event · 3 grazing events.',
    );
  });
});
