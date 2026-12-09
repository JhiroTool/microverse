# User guide

## Create a world

1. Open Microverse. The World Library shows saved worlds.
2. Tap **Create world**.
3. Choose a biome, a size (Small 24 × 24, Medium 48 × 48, Large 64 × 64),
   temperature, humidity, water coverage and starter vegetation.
4. Give the world a name and tap **Create**. Terrain generates locally from the
   seed shown on the form.

## Move around

- Drag with one finger to pan.
- Pinch with two fingers to zoom.
- Tap a tile to inspect its terrain, water, moisture, nutrients and life.
- Use the tools at the bottom of World Studio:

| Mode | Use |
| --- | --- |
| Observe | Watch without editing |
| Terrain | Paint substrate, water, moisture or nutrients |
| Plant | Place or remove plants |
| Animal | Introduce or remove animals |
| Select | Inspect and edit a region |

## Run the simulation

- Tap play to start and pause to stop. Paused worlds do not progress.
- Choose a speed with the speed control.
- The simulation advances by simulated hours. Weather, seasons and events are
  shown in the environment panel.
- Tap once while paused to advance one tick.
- If the device cannot keep the requested speed, the display shows the
  effective speed. Ecology still advances at the true tick count.

## Protect a world

- **Undo/redo** reverses or repeats sandbox edits in the current session.
- **Snapshots** copy the complete world. Give a snapshot a name so you can find
  it later.
- **Restore** replaces the current world with a snapshot. The app asks first.
- **Duplicate from snapshot** creates a separate world. The source is unchanged.
- Safety and recovery snapshots are kept apart from your manual snapshots.

## Observatory

Open the Observatory from a world. It shows population history, environmental
trends, species metrics and the food web. Choose a range and export CSV or JSON
through the Android share sheet. The Observatory never changes the world.

## Experiment Laboratory

1. Choose a world as the baseline.
2. Create a control scenario and one or more treatment scenarios.
3. Set environmental variables and scheduled interventions.
4. Choose a duration and run the experiment.
5. Compare the results, then open a completed scenario as its own world if you
   want to keep exploring it.

Experiments run on a copy. They do not change the source world.

## Offline evolution

Worlds can evolve while the app is closed. Enable offline evolution globally in
Settings or per world in the world's settings. Choose a rate and a maximum
elapsed time. When you return, Microverse shows progress, then a summary.
Offline evolution is cancellable. Time is never applied twice.

## Immersive observation and photography

- **Immersive mode** hides the editing interface. Pan and zoom still work. Tap
  **Exit** to return.
- **Photography mode** captures the rendered canvas as a PNG and opens the
  Android share sheet. Photos are stored in app cache and can be removed with
  **Clear temporary files**.
- Photography does not use the camera and asks for no camera permission.

## Personalise

Open **Settings**:

- Graphics profile (Battery saver, Balanced, High quality) and advanced switches.
- Ambient audio, rain and water volumes.
- Haptics, reduced motion and extra immersive information.
- Offline evolution defaults and summaries.

Reduced motion stops screen transitions, weather particles and the water sheen,
and removes camera-follow animation.

## Backups

- **Export world** writes a `.microverse` archive and opens the share sheet.
- **Create library backup** exports all ready worlds in one file.
- **Import** reads a world, snapshot or library archive, checks it, then asks
  before restoring.

Keep archives outside the app. Uninstalling Microverse deletes its database, and
Android cloud backup is disabled for this app.
