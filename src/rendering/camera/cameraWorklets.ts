import type { SharedValue } from 'react-native-reanimated';

import {
  MAX_ZOOM,
  MIN_ZOOM,
  PAN_MARGIN_PX,
  type CameraState,
  type Viewport,
} from './camera';
import type { ContentBounds } from '../isometric/projection';

/**
 * Worklet copies of the camera maths.
 *
 * Gesture handlers run on the UI thread, so panning and pinching must clamp the
 * camera there instead of round-tripping through React. These mirror
 * `camera.ts`; keep them in sync if the model changes.
 */

/**
 * Writes a new camera snapshot. Reanimated shared values are mutable by
 * design; the write lives here so component files stay free of hook-value
 * mutations (React's compiler lint treats those as render-time mutation).
 */
export function applyCamera(camera: SharedValue<CameraState>, next: CameraState): void {
  'worklet';
  camera.value = next;
}

export function applyViewport(viewport: SharedValue<Viewport>, next: Viewport): void {
  'worklet';
  viewport.value = next;
}

export function clampCameraWorklet(
  camera: CameraState,
  bounds: ContentBounds,
  viewport: Viewport,
): CameraState {
  'worklet';
  const scale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, camera.scale));
  const halfVisibleX = Math.max(0, viewport.width / 2 - PAN_MARGIN_PX) / scale;
  const halfVisibleY = Math.max(0, viewport.height / 2 - PAN_MARGIN_PX) / scale;

  return {
    focusX: Math.max(bounds.minX - halfVisibleX, Math.min(bounds.maxX + halfVisibleX, camera.focusX)),
    focusY: Math.max(bounds.minY - halfVisibleY, Math.min(bounds.maxY + halfVisibleY, camera.focusY)),
    scale,
  };
}

export function panCameraWorklet(
  camera: CameraState,
  dxPixels: number,
  dyPixels: number,
  bounds: ContentBounds,
  viewport: Viewport,
): CameraState {
  'worklet';
  return clampCameraWorklet(
    {
      focusX: camera.focusX - dxPixels / camera.scale,
      focusY: camera.focusY - dyPixels / camera.scale,
      scale: camera.scale,
    },
    bounds,
    viewport,
  );
}

export function zoomCameraWorklet(
  camera: CameraState,
  focalX: number,
  focalY: number,
  nextScale: number,
  bounds: ContentBounds,
  viewport: Viewport,
): CameraState {
  'worklet';
  const scale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextScale));
  const worldX = (focalX - viewport.width / 2) / camera.scale + camera.focusX;
  const worldY = (focalY - viewport.height / 2) / camera.scale + camera.focusY;

  return clampCameraWorklet(
    {
      focusX: worldX - (focalX - viewport.width / 2) / scale,
      focusY: worldY - (focalY - viewport.height / 2) / scale,
      scale,
    },
    bounds,
    viewport,
  );
}
