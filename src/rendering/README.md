# rendering/ — isometric terrain renderer

Reads stored terrain; never mutates planes, never calls terrain commands, never
calls generation. React Native + Skia only (no WebView, no game engine).

## Contract

- One Skia `<Canvas>` and one `Picture` for the whole world: no React component
  per tile. The picture is rebuilt only when `renderVersion` changes, not per
  frame or camera move.
- Camera lives in Reanimated shared values; pan/pinch run on the UI thread and
  never re-render React or rebuild terrain.
- Stable draw order: tiles are recorded in increasing `x + y` (painter's order),
  sides before tops, so raised tiles correctly overlap lower foreground tiles.
- Hit testing inverts each possible elevation level and picks the front-most
  visible tile, so a tap on a raised tile selects that tile, not the ground
  behind it. Camera is clamped so the world cannot be lost off-screen.

## Files

```
isometric/projection.ts    world ⇄ isometric coordinates, content bounds
isometric/terrainPicture.ts  builds the world picture, selection/brush paths
isometric/hitTest.ts       elevation-aware tile picking
camera/camera.ts           focus + zoom model, fit/clamp/pan/zoom maths
camera/cameraWorklets.ts   worklet copies for gesture handlers
TerrainCanvas.tsx          Canvas, gestures, overlays
```

## Integration

`src/features/world-studio/WorldStudioScreen.tsx` hosts `TerrainCanvas` with
floating controls, the inspector panel and the editing toolbar. Worlds without
generated terrain show an honest generation state, never a mock world.
