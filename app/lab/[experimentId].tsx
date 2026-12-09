import { useLocalSearchParams } from 'expo-router';

import { ExperimentDetailScreen } from '@/features/laboratory/ExperimentDetailScreen';

export default function ExperimentDetailRoute() {
  const { experimentId } = useLocalSearchParams<{ experimentId: string }>();
  return <ExperimentDetailScreen experimentId={String(experimentId)} />;
}
