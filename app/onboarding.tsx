import { useLocalSearchParams } from 'expo-router';

import { OnboardingScreen } from '@/features/onboarding/OnboardingScreen';

export default function OnboardingRoute() {
  const parameters = useLocalSearchParams();
  const replay = parameters.replay === '1';
  return <OnboardingScreen replay={replay} />;
}
