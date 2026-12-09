import { useLocalSearchParams } from 'expo-router';

import { WorldStudioScreen } from '@/features/world-studio/WorldStudioScreen';
import type { TerrainOverlayId } from '@/rendering/environment/overlay';

const OVERLAYS = new Set<TerrainOverlayId>([
  'normal',
  'moisture',
  'water',
  'elevation',
  'vegetation',
  'health',
  'nutrients',
  'shade',
  'organisms',
  'habitat',
  'food',
  'organic',
  'population',
]);

export default function WorldStudioRoute() {
  const parameters = useLocalSearchParams();
  const raw = parameters.worldId;
  const worldId = typeof raw === 'string' && raw.length > 0 ? raw : undefined;
  const overlayRaw = typeof parameters.overlay === 'string' ? parameters.overlay : null;
  const overlay =
    overlayRaw && OVERLAYS.has(overlayRaw as TerrainOverlayId)
      ? (overlayRaw as TerrainOverlayId)
      : undefined;
  const x = typeof parameters.x === 'string' ? Number(parameters.x) : NaN;
  const y = typeof parameters.y === 'string' ? Number(parameters.y) : NaN;
  const focus =
    Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 ? { x, y } : undefined;
  return <WorldStudioScreen worldId={worldId} initialOverlay={overlay} initialFocus={focus} />;
}
