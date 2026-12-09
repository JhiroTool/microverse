import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';

import type { BiomeId } from '@/domain/biomes';
import { useAppStore } from '@/store/appStore';

/**
 * Central ambience director.
 *
 * Three bounded layers (biome, rain, water) are created once and reused. The
 * service only changes volume and playback; it never reads or writes
 * simulation state. All sources are local WAV loops generated for Microverse.
 */

const BIOME_SOURCES: Record<BiomeId, number> = {
  temperate_forest: require('../../../assets/audio/ambience-temperate_forest.wav'),
  desert: require('../../../assets/audio/ambience-desert.wav'),
  wetland: require('../../../assets/audio/ambience-wetland.wav'),
  tropical_island: require('../../../assets/audio/ambience-tropical_island.wav'),
  frozen_tundra: require('../../../assets/audio/ambience-frozen_tundra.wav'),
};

const RAIN_SOURCE = require('../../../assets/audio/weather-rain.wav');
const WATER_SOURCE = require('../../../assets/audio/ambience-water.wav');

interface Layers {
  biome: AudioPlayer | null;
  rain: AudioPlayer | null;
  water: AudioPlayer | null;
}

const layers: Layers = { biome: null, rain: null, water: null };
let currentBiome: BiomeId | null = null;
let rainTarget = 0;
let active = false;
let fadeTimer: ReturnType<typeof setInterval> | null = null;
let started = false;

function settings() {
  return useAppStore.getState().settings;
}

function effective() {
  const value = settings();
  const enabled = value.ambientAudioEnabled && value.masterVolume > 0;
  return {
    enabled,
    biome: enabled ? value.masterVolume * value.ambientVolume * 0.55 : 0,
    rain: enabled ? value.masterVolume * value.weatherVolume * 0.6 : 0,
    water: enabled ? value.masterVolume * value.ambientVolume * 0.3 : 0,
  };
}

function ensurePlayer(
  key: keyof Layers,
  source: number,
): AudioPlayer | null {
  const existing = layers[key];
  if (existing) {
    return existing;
  }
  try {
    const player = createAudioPlayer(source);
    player.loop = true;
    player.volume = 0;
    player.play();
    layers[key] = player;
    return player;
  } catch {
    return null;
  }
}

function targetVolumes(): { biome: number; rain: number; water: number } {
  const levels = effective();
  if (!levels.enabled || !active) {
    return { biome: 0, rain: 0, water: 0 };
  }
  return {
    biome: currentBiome ? levels.biome : 0,
    rain: levels.rain * rainTarget,
    water: currentBiome === 'wetland' || currentBiome === 'tropical_island' ? levels.water : 0,
  };
}

function applyVolumes(): void {
  const target = targetVolumes();
  if (layers.biome) {
    layers.biome.volume = target.biome;
  }
  if (layers.rain) {
    layers.rain.volume = target.rain;
  }
  if (layers.water) {
    layers.water.volume = target.water;
  }
}

/** Short bounded fade; no per-frame work and no unbounded timers. */
function fadeToTargets(): void {
  if (fadeTimer) {
    return;
  }
  let steps = 0;
  fadeTimer = setInterval(() => {
    const target = targetVolumes();
    const silent = target.biome === 0 && target.rain === 0 && target.water === 0;
    for (const key of ['biome', 'rain', 'water'] as const) {
      const player = layers[key];
      if (!player) {
        continue;
      }
      const goal = target[key];
      player.volume = player.volume + (goal - player.volume) * 0.35;
      if (Math.abs(player.volume - goal) < 0.01) {
        player.volume = goal;
      }
    }
    steps += 1;
    if (silent && steps > 8) {
      // Leaving the studio must not keep three silent loops decoding forever.
      // Pause them once the fade is inaudible; resume() restarts them later.
      pauseLayers();
      stopFade();
      return;
    }
    if (steps > 24) {
      stopFade();
    }
  }, 90);
}

function stopFade(): void {
  if (fadeTimer) {
    clearInterval(fadeTimer);
    fadeTimer = null;
  }
}

function pauseLayers(): void {
  for (const key of ['biome', 'rain', 'water'] as const) {
    try {
      layers[key]?.pause();
    } catch {
      // Ignore playback errors.
    }
  }
}

function releaseLayers(): void {
  stopFade();
  for (const key of ['biome', 'rain', 'water'] as const) {
    const player = layers[key];
    if (!player) {
      continue;
    }
    try {
      player.pause();
      player.release();
    } catch {
      // A released player must never break navigation.
    }
    layers[key] = null;
  }
  currentBiome = null;
}

/** Starts or retunes the ambience for the world currently on screen. */
export function setWorldAmbience(input: {
  biomeId: BiomeId | null;
  rainIntensity: number;
}): void {
  const enabled = settings().ambientAudioEnabled && settings().masterVolume > 0;
  if (!input.biomeId || !enabled) {
    currentBiome = null;
    rainTarget = 0;
    applyVolumes();
    return;
  }
  active = AppState.currentState === 'active';
  currentBiome = input.biomeId;
  rainTarget = Math.max(0, Math.min(1, input.rainIntensity));
  ensurePlayer('biome', BIOME_SOURCES[currentBiome]);
  ensurePlayer('rain', RAIN_SOURCE);
  ensurePlayer('water', WATER_SOURCE);
  // The layers may be paused after a previous silent fade.
  if (active) {
    for (const key of ['biome', 'rain', 'water'] as const) {
      try {
        layers[key]?.play();
      } catch {
        // Ignore playback errors.
      }
    }
  }
  fadeToTargets();
}

export function stopWorldAmbience(): void {
  currentBiome = null;
  rainTarget = 0;
  fadeToTargets();
}

function suspend(): void {
  active = false;
  stopFade();
  pauseLayers();
}

function resume(): void {
  active = true;
  if (!currentBiome) {
    return;
  }
  for (const key of ['biome', 'rain', 'water'] as const) {
    try {
      layers[key]?.play();
    } catch {
      // Ignore playback errors.
    }
  }
  fadeToTargets();
}

function configureMode(): void {
  void setAudioModeAsync({
    playsInSilentMode: true,
    shouldPlayInBackground: false,
    interruptionMode: 'mixWithOthers',
  }).catch(() => undefined);
}

/** Applies preference changes and app lifecycle to the running layers. */
export function startAudioLifecycle(): () => void {
  if (started) {
    return () => undefined;
  }
  started = true;
  configureMode();

  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      resume();
    } else {
      suspend();
    }
  });

  let previous = settings();
  const unsubscribe = useAppStore.subscribe((store) => {
    const next = store.settings;
    if (next === previous) {
      return;
    }
    const audioChanged =
      next.ambientAudioEnabled !== previous.ambientAudioEnabled ||
      next.masterVolume !== previous.masterVolume ||
      next.ambientVolume !== previous.ambientVolume ||
      next.weatherVolume !== previous.weatherVolume;
    previous = next;
    if (!audioChanged) {
      return;
    }
    if (!next.ambientAudioEnabled || next.masterVolume <= 0) {
      releaseLayers();
      return;
    }
    fadeToTargets();
  });

  return () => {
    appState.remove();
    unsubscribe();
    started = false;
  };
}
