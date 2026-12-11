import {
  Canvas,
  Circle,
  Fill,
  Group,
  ImageFormat,
  Path,
  Picture,
  useCanvasRef,
  type Transforms3d,
} from '@shopify/react-native-skia';
import { useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  Easing,
  cancelAnimation,
  runOnJS,
  runOnUI,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { TEMPERATE_FOREST_SIMULATION } from '@/domain/simulation/rules';
import { photoCrop, type PhotoFrameId } from '@/domain/photography';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { BrushSizeId } from '@/domain/terrain/constants';
import { elevationAt } from '@/domain/terrain/grid';
import type { TerrainGrid } from '@/domain/terrain/types';
import type { VegetationState } from '@/domain/vegetation/types';
import type {
  OrganismSpeciesId,
  OrganismState,
} from '@/domain/organisms/types';
import { simulatedTimeOf } from '@/engine/simulation/clock';
import { colors } from '@/theme';

import { isEditingTool, brushOffsets, type TerrainToolId } from '@/engine/terrain/commands';
import {
  fitCamera,
  screenToWorld,
  zoomCameraAtCenter,
  type CameraState,
  type Viewport,
} from './camera/camera';
import { applyCamera, applyViewport, panCameraWorklet, zoomCameraWorklet } from './camera/cameraWorklets';
import { pickTileAtWorldPoint, type TileCoordinate } from './isometric/hitTest';
import {
  tileCenterWorld,
  worldContentBounds,
  type ContentBounds,
} from './isometric/projection';
import {
  buildBrushPath,
  buildOrganismPicture,
  buildTerrainPicture,
  buildTileOutlinePath,
} from './isometric/terrainPicture';
import { LightingLayer } from './environment/LightingLayer';
import { FogLayer, RainLayer } from './environment/RainLayer';
import { buildSnowIcePicture } from './environment/snow';
import { buildWaterShimmerPicture } from './environment/water';
import { buildOverlayPicture, type TerrainOverlayId } from './environment/overlay';
import { isRainCondition, isSnowCondition } from '@/domain/environment/types';
import type { RenderQuality } from '@/domain/settings';

/**
 * The single interactive terrain canvas.
 *
 * - terrain is one baked `Picture` (rebuilt only when the grid changes)
 * - the camera lives in Reanimated shared values, so panning and pinching never
 *   re-render React and never touch terrain
 * - navigation mode pans and inspects; an editing tool paints on tap and drag
 * - selection and brush outlines are drawn as small overlays above the world
 */

export interface TerrainCanvasHandle {
  zoomBy: (factor: number) => void;
  reset: () => void;
  /** Centers a recorded observation location without changing world state. */
  focusTile: (x: number, y: number) => void;
  /** PNG base64 of the rendered world canvas. Null when Skia cannot capture. */
  capturePng: (frame: PhotoFrameId) => Promise<string | null>;
}

const BALANCED_QUALITY: RenderQuality = {
  profile: 'balanced',
  terrainDetail: 'standard',
  weatherParticles: 28,
  weatherEnabled: true,
  waterAnimation: true,
  contactShadows: true,
  foliageMovement: true,
};

export interface TerrainCanvasProps {
  grid: TerrainGrid;
  /** Bumped whenever the terrain planes change, to rebuild the picture. */
  renderVersion: number;
  tool: TerrainToolId;
  brush: BrushSizeId;
  /** Live simulation snapshot; drives lighting, rain and the overlay. */
  simulation?: WorldSimulation | null;
  /** Living vegetation baked into the world picture. */
  vegetation?: VegetationState | null;
  /** Bumped whenever vegetation changes, to rebuild the world picture. */
  vegetationRevision?: number;
  /** Living and dead organisms baked into the world picture. */
  organisms?: OrganismState | null;
  /** Bumped whenever organisms change, to rebuild the world picture. */
  organismsRevision?: number;
  /** Optional organism the camera follows; null resumes manual camera. */
  followOrganismId?: number | null;
  /** Ring drawn around one organism selected for inspection. */
  selectedOrganismId?: number | null;
  /** Called when manual panning or an organism's removal ends following. */
  onCancelFollow?: () => void;
  /** Observation overlay; never modifies stored terrain. */
  overlay?: TerrainOverlayId;
  /** Species whose habitat the habitat overlay evaluates. */
  overlayOrganismSpecies?: OrganismSpeciesId | null;
  /** Vegetation tools also paint on tap/drag instead of panning. */
  editing?: boolean;
  /** Presentation workload from the graphics profile. Never affects ecology. */
  quality?: RenderQuality;
  /** Immersive or photography mode: hides selection and brush indicators. */
  chromeHidden?: boolean;
  /** In-app reduced-motion preference; suppresses decorative movement. */
  reducedMotion?: boolean;
  selected: TileCoordinate | null;
  onSelect: (tile: TileCoordinate | null) => void;
  onPaint: (tile: TileCoordinate) => void;
  canvasRef?: React.Ref<TerrainCanvasHandle>;
  photoFrame?: PhotoFrameId;
}

const MIN_PAN_DISTANCE = 3;

export function TerrainCanvas({
  grid,
  renderVersion,
  tool,
  brush,
  simulation = null,
  vegetation = null,
  vegetationRevision = 0,
  organisms = null,
  organismsRevision = 0,
  followOrganismId = null,
  selectedOrganismId = null,
  onCancelFollow,
  overlay = 'normal',
  overlayOrganismSpecies = null,
  editing,
  quality = BALANCED_QUALITY,
  chromeHidden = false,
  reducedMotion = false,
  photoFrame,
  selected,
  onSelect,
  onPaint,
  canvasRef,
}: TerrainCanvasProps) {
  const editingMode = editing ?? isEditingTool(tool);
  const skiaCanvas = useCanvasRef();
  const [viewport, setViewport] = useState<Viewport>({ width: 0, height: 0 });
  const bounds = useMemo<ContentBounds>(
    () => worldContentBounds(grid.width, grid.height),
    [grid.width, grid.height],
  );

  const viewportShared = useSharedValue<Viewport>({ width: 0, height: 0 });
  const camera = useSharedValue<CameraState>({
    focusX: bounds.centerX,
    focusY: bounds.centerY,
    scale: 1,
  });

  // screen = (world − focus) · scale + viewport centre, derived on the UI
  // thread so panning and zooming never re-render React.
  const transform = useDerivedValue<Transforms3d>(() => {
    const current = camera.value;
    const view = viewportShared.value;
    return [
      { translateX: view.width / 2 - current.focusX * current.scale },
      { translateY: view.height / 2 - current.focusY * current.scale },
      { scale: current.scale },
    ];
  });

  // `renderVersion` is a real input: it invalidates the cached picture after
  // in-place plane edits, which the lint rule cannot see on its own.
  const terrain = useMemo(
    () => ({
      picture: buildTerrainPicture(grid, vegetation, {
        detail: quality.terrainDetail,
        contactShadows: quality.contactShadows,
      }).picture,
      revision: renderVersion + vegetationRevision,
    }),
    [grid, quality.contactShadows, quality.terrainDetail, renderVersion, vegetation, vegetationRevision],
  );

  const waterShimmer = useMemo(
    () => buildWaterShimmerPicture(grid),
    // Presentation only: water is authoritative; the revision only invalidates
    // the cached picture after an in-place terrain edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [grid, renderVersion],
  );

  // A slow sheen pulse reads as moving surface water. It is decorative only:
  // depth and coverage stay exactly as stored, and the effect stops entirely
  // in reduced-motion or Battery saver mode.
  const shimmerOpacity = useSharedValue(0.5);
  useEffect(() => {
    if (!quality.waterAnimation || reducedMotion || !waterShimmer) {
      cancelAnimation(shimmerOpacity);
      shimmerOpacity.value = 0.5;
      return;
    }
    shimmerOpacity.value = withRepeat(
      withTiming(0.95, { duration: 2800, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(shimmerOpacity);
  }, [quality.waterAnimation, reducedMotion, shimmerOpacity, waterShimmer]);

  const organismTick = simulation?.tick ?? 0;
  const organismDrawing = useMemo(
    () => ({
      picture: buildOrganismPicture(grid, organisms, organismTick, {
        contactShadows: quality.contactShadows,
      }).picture,
      revision: organismsRevision + organismTick,
    }),
    [grid, organisms, organismsRevision, organismTick, quality.contactShadows],
  );

  const environmentRevision = simulation?.environment?.revision ?? 0;
  const snowIce = useMemo(
    () => ({
      picture: buildSnowIcePicture(grid, simulation?.environment),
      revision: renderVersion + environmentRevision,
    }),
    [environmentRevision, grid, renderVersion, simulation?.environment],
  );
  const simulationRevision = simulation?.revision ?? 0;
  const simulatedTime = useMemo(
    () =>
      simulation
        ? simulatedTimeOf(simulation.tick, TEMPERATE_FOREST_SIMULATION)
        : null,
    [simulation],
  );

  // Overlays re-bake only while active, and follow published simulation values.
  // `renderVersion` and `simulationRevision` are deliberate invalidation inputs.
  const overlayDrawing = useMemo(
    () => ({
      picture: buildOverlayPicture(
        grid,
        overlay,
        vegetation,
        organisms,
        overlayOrganismSpecies,
      ),
      revision:
        renderVersion +
        simulationRevision +
        vegetationRevision +
        organismsRevision,
    }),
    [
      grid,
      organisms,
      organismsRevision,
      overlay,
      overlayOrganismSpecies,
      renderVersion,
      simulationRevision,
      vegetation,
      vegetationRevision,
    ],
  );

  const selection = useMemo(
    () => ({
      path:
        selected && !chromeHidden ? buildTileOutlinePath(grid, selected.x, selected.y) : null,
      revision: renderVersion,
    }),
    [chromeHidden, grid, renderVersion, selected],
  );

  const footprint = useMemo(
    () => ({
      path:
        selected && editingMode && !chromeHidden
          ? buildBrushPath(grid, selected.x, selected.y, brushOffsets(brush))
          : null,
      revision: renderVersion,
    }),
    [brush, chromeHidden, editingMode, grid, renderVersion, selected],
  );

  const followedOrganism = useMemo(
    () =>
      followOrganismId === null
        ? null
        : (organisms?.entities.find((entity) => entity.id === followOrganismId) ?? null),
    [followOrganismId, organisms],
  );

  useEffect(() => {
    if (followOrganismId === null) {
      return;
    }
    if (!followedOrganism || followedOrganism.dead) {
      onCancelFollow?.();
      return;
    }
    const center = tileCenterWorld(
      followedOrganism.x,
      followedOrganism.y,
      elevationAt(grid, followedOrganism.x, followedOrganism.y),
    );
    const scale = camera.value.scale;
    const duration = reducedMotion ? 0 : 360;
    runOnUI(
      (
        shared: { value: CameraState },
        focusX: number,
        focusY: number,
        zoom: number,
        timing: number,
      ) => {
        'worklet';
        shared.value = {
          focusX: withTiming(focusX, { duration: timing }),
          focusY: withTiming(focusY, { duration: timing }),
          scale: zoom,
        };
      },
    )(camera, center.x, center.y, scale, duration);
  }, [camera, followOrganismId, followedOrganism, grid, onCancelFollow, reducedMotion]);

  const selectedOrganism = useMemo(
    () =>
      selectedOrganismId === null
        ? null
        : (organisms?.entities.find((entity) => entity.id === selectedOrganismId) ?? null),
    [organisms, selectedOrganismId],
  );
  const selectedOrganismCenter = selectedOrganism
    ? tileCenterWorld(
        selectedOrganism.x,
        selectedOrganism.y,
        elevationAt(grid, selectedOrganism.x, selectedOrganism.y),
      )
    : null;

  const tileFromScreen = useCallback(
    (screenX: number, screenY: number): TileCoordinate | null => {
      if (viewport.width === 0 || viewport.height === 0) {
        return null;
      }
      const world = screenToWorld({ x: screenX, y: screenY }, camera.value, viewport);
      const hit = pickTileAtWorldPoint(grid, world);
      return hit ? { x: hit.x, y: hit.y } : null;
    },
    [camera, grid, viewport],
  );

  const selectAt = useCallback(
    (screenX: number, screenY: number) => {
      onSelect(tileFromScreen(screenX, screenY));
    },
    [onSelect, tileFromScreen],
  );

  const paintAt = useCallback(
    (screenX: number, screenY: number) => {
      const tile = tileFromScreen(screenX, screenY);
      if (tile) {
        onPaint(tile);
      }
    },
    [onPaint, tileFromScreen],
  );

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .minDistance(MIN_PAN_DISTANCE)
      .onStart((event) => {
        if (followOrganismId !== null) {
          runOnJS(onCancelFollow ?? (() => undefined))();
        }
        if (editingMode) {
          runOnJS(paintAt)(event.x, event.y);
        }
      })
      .onChange((event) => {
        if (editingMode) {
          runOnJS(paintAt)(event.x, event.y);
          return;
        }
        applyCamera(
          camera,
          panCameraWorklet(
            camera.value,
            event.changeX,
            event.changeY,
            bounds,
            viewportShared.value,
          ),
        );
      });

    const pinch = Gesture.Pinch()
      .onStart(() => {
        if (followOrganismId !== null) {
          runOnJS(onCancelFollow ?? (() => undefined))();
        }
      })
      .onChange((event) => {
        applyCamera(
          camera,
          zoomCameraWorklet(
            camera.value,
            event.focalX,
            event.focalY,
            camera.value.scale * event.scaleChange,
            bounds,
            viewportShared.value,
          ),
        );
      });

    const tap = Gesture.Tap()
      .maxDuration(350)
      .onEnd((event, success) => {
        if (!success) {
          return;
        }
        if (editingMode) {
          runOnJS(paintAt)(event.x, event.y);
          return;
        }
        runOnJS(selectAt)(event.x, event.y);
      });

    return Gesture.Simultaneous(pinch, Gesture.Exclusive(pan, tap));
  }, [
    bounds,
    camera,
    editingMode,
    followOrganismId,
    onCancelFollow,
    paintAt,
    selectAt,
    viewportShared,
  ]);

  useImperativeHandle(
    canvasRef,
    () => ({
      zoomBy: (factor: number) => {
        if (viewport.width === 0) {
          return;
        }
        applyCamera(camera, zoomCameraAtCenter(camera.value, factor, bounds, viewport));
      },
      reset: () => {
        if (viewport.width === 0) {
          return;
        }
        applyCamera(camera, fitCamera(bounds, viewport));
      },
      focusTile: (x: number, y: number) => {
        if (viewport.width === 0) {
          return;
        }
        if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) {
          return;
        }
        const center = tileCenterWorld(x, y, elevationAt(grid, x, y));
        applyCamera(camera, {
          focusX: center.x,
          focusY: center.y,
          scale: Math.max(1.6, camera.value.scale),
        });
      },
      capturePng: async (frame) => {
        try {
          const crop = frame === 'full' ? undefined : photoCrop(viewport.width, viewport.height, frame);
          const image = await skiaCanvas.current?.makeImageSnapshotAsync(crop);
          if (!image) {
            return null;
          }
          try {
            return image.encodeToBase64(ImageFormat.PNG, 100);
          } finally {
            image.dispose();
          }
        } catch {
          return null;
        }
      },
    }),
    [bounds, camera, grid, skiaCanvas, viewport],
  );

  const handleLayout = useCallback(
    (event: { nativeEvent: { layout: { width: number; height: number } } }) => {
      const { width, height } = event.nativeEvent.layout;
      if (width <= 0 || height <= 0) {
        return;
      }

      const next = { width, height };
      applyViewport(viewportShared, next);
      applyCamera(camera, fitCamera(bounds, next));
      setViewport((previous) =>
        Math.abs(previous.width - width) < 1 && Math.abs(previous.height - height) < 1
          ? previous
          : next,
      );
    },
    [bounds, camera, viewportShared],
  );

  const frame = photoFrame && photoFrame !== 'full' && viewport.width > 0
    ? photoCrop(viewport.width, viewport.height, photoFrame)
    : null;
  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.container}
        onLayout={handleLayout}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`Interactive world canvas, ${grid.width} by ${grid.height} tiles. Pinch to zoom, drag to ${editingMode ? 'edit' : 'pan'}.`}
      >
        <Canvas style={styles.fill} ref={skiaCanvas}>
          <Fill color={colors.surfaceSunken} />
          <Group transform={transform}>
            <Picture picture={terrain.picture} />
            {quality.waterAnimation && waterShimmer ? (
              <Group opacity={shimmerOpacity}>
                <Picture picture={waterShimmer} />
              </Group>
            ) : null}
            {snowIce.picture ? <Picture picture={snowIce.picture} /> : null}
            <Picture picture={organismDrawing.picture} />
            {overlayDrawing.picture ? <Picture picture={overlayDrawing.picture} /> : null}
            {footprint.path ? (
              <Path
                path={footprint.path}
                style="fill"
                color={colors.textPrimary}
                opacity={0.22}
              />
            ) : null}
            {footprint.path ? (
              <Path
                path={footprint.path}
                style="stroke"
                strokeWidth={1}
                color={colors.textPrimary}
              />
            ) : null}
            {selection.path ? (
              <Path
                path={selection.path}
                style="stroke"
                strokeWidth={2}
                color={colors.sun}
              />
            ) : null}
            {selectedOrganismCenter ? (
              <Circle
                cx={selectedOrganismCenter.x}
                cy={selectedOrganismCenter.y - 4}
                r={9}
                style="stroke"
                strokeWidth={2}
                color={colors.sun}
              />
            ) : null}
          </Group>
          {simulation && simulatedTime ? (
          <LightingLayer
            sunlight={simulation.sunlight}
            phase={simulatedTime.phase}
            seasonId={simulation.environment?.seasonId ?? null}
          />
        ) : null}
        {quality.weatherEnabled &&
        simulation &&
        isRainCondition(simulation.weather) &&
        simulation.rainfallIntensity > 0 ? (
          <RainLayer
            intensity={simulation.rainfallIntensity}
            maxParticles={quality.weatherParticles}
            animate={!reducedMotion && quality.profile !== 'battery'}
            width={viewport.width}
            height={viewport.height}
          />
        ) : null}
        {quality.weatherEnabled && simulation && isSnowCondition(simulation.weather) ? (
          <RainLayer
            kind="snow"
            intensity={simulation.environment?.weather.intensity ?? 0.5}
            maxParticles={quality.weatherParticles}
            animate={!reducedMotion && quality.profile !== 'battery'}
            width={viewport.width}
            height={viewport.height}
          />
        ) : null}
        {quality.weatherEnabled && simulation?.weather === 'fog' ? (
          <FogLayer intensity={simulation.environment?.weather.intensity ?? 0.5} />
        ) : null}
        </Canvas>
        {frame ? (
          <View pointerEvents="none" style={[styles.photoFrame, {
            left: frame.x, top: frame.y, width: frame.width, height: frame.height,
          }]} />
        ) : null}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surfaceSunken,
    overflow: 'hidden',
  },
  fill: {
    flex: 1,
  },
  photoFrame: { position: 'absolute', borderWidth: 1, borderColor: colors.textPrimary },
});
