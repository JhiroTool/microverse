// Per-weight imports keep unused faces out of the bundle: importing the package
// barrel would ship every weight of both families (~12 MB of assets).
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ToastProvider } from '@/components/feedback/Toast';
import { AppOpening } from '@/features/startup/AppOpening';
import { StartupErrorScreen } from '@/features/startup/StartupErrorScreen';
import { useAppStore } from '@/store/appStore';
import { colors } from '@/theme';

// Hold the splash until storage and fonts are ready; never to add polish time.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const status = useAppStore((state) => state.status);
  const error = useAppStore((state) => state.error);
  const reducedMotion = useAppStore((state) => state.settings.reducedMotion);
  const initialize = useAppStore((state) => state.initialize);
  const retry = useAppStore((state) => state.retry);

  const [openingDone, setOpeningDone] = useState(false);
  const handleOpeningFinished = useCallback(() => setOpeningDone(true), []);

  const [fontsLoaded, fontError] = useFonts({
    Fraunces_600SemiBold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
  });

  useEffect(() => {
    void initialize();
  }, [initialize]);

  const fontsReady = fontsLoaded || fontError !== null;
  const ready = status === 'ready' && fontsReady;

  useEffect(() => {
    if (ready || status === 'error') {
      void SplashScreen.hideAsync();
    }
  }, [ready, status]);

  const showOpening = status !== 'error' && !openingDone;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        {status === 'error' ? (
          <StartupErrorScreen
            message={error ?? 'Local storage could not be prepared.'}
            onRetry={() => void retry()}
          />
        ) : ready && openingDone ? (
          <ToastProvider>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.background },
                animation: reducedMotion ? 'none' : 'fade',
                animationDuration: reducedMotion ? 0 : 180,
              }}
            >
              <Stack.Screen name="index" />
              <Stack.Screen name="onboarding" />
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="world/create" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="world/[worldId]" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="observatory/[worldId]" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="lab/create" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="lab/[experimentId]" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="+not-found" />
            </Stack>
          </ToastProvider>
        ) : null}
        {showOpening ? (
          <AppOpening reducedMotion={reducedMotion} onFinished={handleOpeningFinished} />
        ) : null}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
