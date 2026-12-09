import { Redirect } from 'expo-router';

import { useAppStore } from '@/store/appStore';

/**
 * Entry gate. The root layout only renders children once storage and fonts are
 * ready, so this decision is always made against fully loaded preferences.
 */
export default function IndexRoute() {
  const onboardingCompleted = useAppStore((state) => state.settings.onboardingCompleted);
  return <Redirect href={onboardingCompleted ? '/worlds' : '/onboarding'} />;
}
