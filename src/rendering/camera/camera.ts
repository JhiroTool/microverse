import type { ContentBounds, WorldPoint } from '../isometric/projection';

/**
 * Camera model.
 *
 * The camera stores a world-space focus point and a zoom level. Screen
 * position is derived as:
 *
 *   screen = (world − focus) · scale + viewportCentre
 *
 * Focus and scale are presentation state only: the terrain grid never changes
 * because of a camera movement.
 */

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3.2;
export const DEFAULT_FIT_MARGIN = 0.86;
export const PAN_MARGIN_PX = 64;

export interface CameraState {
  focusX: number;
  focusY: number;
  scale: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) {
    return 1;
  }
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, scale));
}

export function worldToScreen(
  point: WorldPoint,
  camera: CameraState,
  viewport: Viewport,
): WorldPoint {
  return {
    x: (point.x - camera.focusX) * camera.scale + viewport.width / 2,
    y: (point.y - camera.focusY) * camera.scale + viewport.height / 2,
  };
}

export function screenToWorld(
  point: WorldPoint,
  camera: CameraState,
  viewport: Viewport,
): WorldPoint {
  return {
    x: (point.x - viewport.width / 2) / camera.scale + camera.focusX,
    y: (point.y - viewport.height / 2) / camera.scale + camera.focusY,
  };
}

/** Fits the whole world into the viewport with a comfortable margin. */
export function fitCamera(
  bounds: ContentBounds,
  viewport: Viewport,
  margin = DEFAULT_FIT_MARGIN,
): CameraState {
  if (viewport.width <= 0 || viewport.height <= 0) {
    return { focusX: bounds.centerX, focusY: bounds.centerY, scale: 1 };
  }
  const scale = Math.min(
    viewport.width / Math.max(1, bounds.width),
    viewport.height / Math.max(1, bounds.height),
  ) * margin;

  return {
    focusX: bounds.centerX,
    focusY: bounds.centerY,
    scale: clampScale(scale),
  };
}

/**
 * Keeps at least part of the terrain reachable: the focus may travel only far
 * enough that the content still overlaps the viewport.
 */
export function clampCamera(
  camera: CameraState,
  bounds: ContentBounds,
  viewport: Viewport,
): CameraState {
  const scale = clampScale(camera.scale);
  const halfVisibleX = Math.max(0, viewport.width / 2 - PAN_MARGIN_PX) / scale;
  const halfVisibleY = Math.max(0, viewport.height / 2 - PAN_MARGIN_PX) / scale;

  const minFocusX = bounds.minX - halfVisibleX;
  const maxFocusX = bounds.maxX + halfVisibleX;
  const minFocusY = bounds.minY - halfVisibleY;
  const maxFocusY = bounds.maxY + halfVisibleY;

  return {
    focusX: Math.max(minFocusX, Math.min(maxFocusX, camera.focusX)),
    focusY: Math.max(minFocusY, Math.min(maxFocusY, camera.focusY)),
    scale,
  };
}

/** Drag in screen pixels moves the terrain with the finger. */
export function panCamera(
  camera: CameraState,
  dxPixels: number,
  dyPixels: number,
  bounds: ContentBounds,
  viewport: Viewport,
): CameraState {
  return clampCamera(
    {
      focusX: camera.focusX - dxPixels / camera.scale,
      focusY: camera.focusY - dyPixels / camera.scale,
      scale: camera.scale,
    },
    bounds,
    viewport,
  );
}

/** Zooms while keeping the world point under `focal` (screen space) fixed. */
export function zoomCamera(
  camera: CameraState,
  focal: WorldPoint,
  nextScale: number,
  bounds: ContentBounds,
  viewport: Viewport,
): CameraState {
  const scale = clampScale(nextScale);
  const worldUnderFocal = screenToWorld(focal, camera, viewport);

  const focusX = worldUnderFocal.x - (focal.x - viewport.width / 2) / scale;
  const focusY = worldUnderFocal.y - (focal.y - viewport.height / 2) / scale;

  return clampCamera({ focusX, focusY, scale }, bounds, viewport);
}

/** Applies a scale multiplier around the viewport centre (button zoom). */
export function zoomCameraAtCenter(
  camera: CameraState,
  factor: number,
  bounds: ContentBounds,
  viewport: Viewport,
): CameraState {
  return zoomCamera(
    camera,
    { x: viewport.width / 2, y: viewport.height / 2 },
    camera.scale * factor,
    bounds,
    viewport,
  );
}
