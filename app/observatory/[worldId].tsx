import { useLocalSearchParams } from 'expo-router';

import { ObservatoryScreen } from '@/features/observatory/ObservatoryScreen';

export default function ObservatoryRoute() {
  const parameters = useLocalSearchParams();
  const raw = parameters.worldId;
  const worldId = typeof raw === 'string' && raw.length > 0 ? raw : undefined;
  return <ObservatoryScreen worldId={worldId} />;
}
