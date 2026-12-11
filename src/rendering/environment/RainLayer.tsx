import { Fill, Group, Line, RoundedRect, vec } from '@shopify/react-native-skia';
import { useEffect } from 'react';
import { Easing, cancelAnimation, useDerivedValue, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

const STREAKS = Array.from({ length: 46 }, (_, index) => ({
  x: ((index * 37 + 11) % 100) / 100,
  y: ((index * 53 + 7) % 100) / 100,
  height: 10 + (index % 3) * 7,
}));

export function RainLayer({ intensity, kind = 'rain', maxParticles, animate, width, height }: {
  intensity: number;
  kind?: 'rain' | 'snow';
  maxParticles: number;
  animate: boolean;
  width: number;
  height: number;
}) {
  const offset = useSharedValue(0);
  const systemReducedMotion = useReducedMotion();
  const transform = useDerivedValue(() => [{ translateY: offset.value }]);
  useEffect(() => {
    offset.set(0);
    if (animate && !systemReducedMotion) {
      offset.set(withRepeat(withTiming(48, { duration: 1100, easing: Easing.linear }), -1, false));
    }
    return () => cancelAnimation(offset);
  }, [animate, offset, systemReducedMotion]);

  const visible = Math.max(0, Math.min(1, intensity));
  const limit = Math.max(4, Math.min(STREAKS.length, Math.round(maxParticles)));
  const count = Math.round(limit * (0.3 + 0.7 * visible));
  const snow = kind === 'snow';
  return (
    <>
      <Fill color={snow ? '#DCE7EA' : '#8FB6D9'} opacity={0.1 + 0.16 * visible} />
      <Group transform={transform} opacity={0.18 + 0.3 * visible}>
        {STREAKS.slice(0, count).map((streak, index) => {
          const x = streak.x * width;
          const y = streak.y * height;
          return snow ? (
            <RoundedRect key={index} x={x} y={y} width={3} height={3} r={1.5} color="#F4F8F7" />
          ) : (
            <Line key={index} p1={vec(x, y)} p2={vec(x - streak.height * 0.21, y + streak.height)}
              strokeWidth={0.75} color="#D8E7EE" />
          );
        })}
      </Group>
    </>
  );
}

export function FogLayer({ intensity }: { intensity: number }) {
  return <Fill color="#D8DFDC" opacity={0.12 + Math.max(0, Math.min(1, intensity)) * 0.35} />;
}
