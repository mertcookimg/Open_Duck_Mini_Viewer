# Architecture

The app is a static React/Three.js site with two robot backends. Commands and
telemetry use the shared types in [`src/types.ts`](../src/types.ts). The UI sends
commands through [`src/robot`](../src/robot); it does not drive the physics clock.

## Design principles

**Give each decision one owner.** Define the label, position and default visibility
of a panel in [the registry](../src/layout/panels.ts). Its React dependencies belong
in the renderer map in [App](../src/App.tsx). Moving a panel changes one entry.
Adding one requires a renderer, and TypeScript checks for it. Similarly, camera
directions, button labels, shortcuts and help share [one definition](../src/components/viewer/cameraPreset.ts).
Keep the center viewer mounted when moving controls.

**Separate decisions from effects.** A sampled frame can lag the live backend.
[Control availability](../src/robot/controlAvailability.ts) applies the same rules
to the frame that paints buttons and the live state used before dispatch.
The worker enforces physical transitions at the control boundary. UI checks
alone cannot protect against commands queued while inference is in progress.

**Keep the clock with its owner.** React samples the current frame. Only the
[control loop](../src/simulation/controlLoop.ts) starts a physics step. Input
can wake that loop, but the clock decides when inference runs. A test can replace
the clock and engine without loading MuJoCo or downloading the policy. The worker
owns loading and messages, and the backend terminates the worker on a switch.

**Make units and resets explicit.** [Command types](../src/types.ts) distinguish
normalized movement from gaze angles in degrees. Apply the dead zone after mixing
inputs and before converting to physical units. A material slot owns its original
tint and rendering flags. Paint restores tint and vertex colors, while inspection
restores opacity, depth and render order. Neither edits physics.

### Changing a command

1. Edit the `Command` union in [types.ts](../src/types.ts). Keep command payloads
   serializable across the worker boundary.
2. Decide how [Animation](../src/robot/Robot.ts) and [Physics Simulation](../src/simulation/runState.ts)
   handle the command. Make a deliberate choice for paused and E-stopped states.
3. Review [queue ordering](../src/simulation/commandQueue.ts). Only combine successive
   values if dropping intermediate ones cannot remove a state transition. Add a test
   for the transition before changing the coalescing rule.
4. Test timing with [a controlled clock](../tests/control-loop.test.mjs) and check
   the browser-facing result with [the worker observer](../tests/support/observeSimulation.ts).
   Enable command or frame history only when an assertion needs it.

See the [maintenance review](refactoring-review.md#maintainability-review) for examples.

## Responsibilities

| Area                                                      | Responsibility                                                                                      |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `App.tsx` and `components/ViewerPanel.tsx`                | Compose the panels and adapt the current telemetry and editing state to the viewer.                 |
| `layout/` and `components/PanelLayout.tsx`                | Define panel visibility and sizing rules and measure the available space.                           |
| `hooks/useRobotControls.ts`                               | Coordinate input, pose drafts and backend selection.                                                |
| `hooks/useTelemetry.ts` and `telemetryHistory.ts`         | Sample the backend and retain a bounded joint history for the current clock.                        |
| `hooks/usePaint.ts`                                       | Share selection, paint actions and saved colors between the viewer and Color panel.                 |
| `robot/controlAvailability.ts`                            | Derive the actions available from backend, loading and E-stop state.                                |
| `robot/backend.ts`                                        | Own the selected backend, terminate replaced workers, and preserve E-stop across mode changes.      |
| `robot/Robot.ts`, `animationGait.ts` and `gaitSampler.ts` | Advance Animation, blend recorded gait curves and integrate odometry.                               |
| `robot/motions.ts` and `gaze.ts`                          | Sample motion keyframes and smooth gaze targets on each backend's own clock.                        |
| `simulation/SimulationRobot.ts`                           | Adapt worker messages to telemetry and handle loading, failure, disposal and focus loss.            |
| `simulation/worker.ts`                                    | Load the engine, queue early input and bridge worker messages.                                      |
| `simulation/controlLoop.ts` and `runState.ts`             | Schedule physics steps and apply commands at control boundaries.                                    |
| `simulation/commandQueue.ts` and `manifest.ts`            | Preserve command ordering while coalescing repeated input, and validate the runtime asset contract. |
| `simulation/engine.ts` and `motorController.ts`           | Manage MuJoCo and ONNX resources and choose motor targets for the active controller.                |
| `simulation/policy.ts` and `modelMap.ts`                  | Encode observations and actions and resolve named model joints, actuators and sensors.              |
| `components/viewer/`                                      | Render telemetry and presentation-only inspection and appearance tools.                             |

Animation reads the bundled gait JSON and never starts a worker or downloads ONNX
or WASM assets. Physics Simulation creates one worker when selected; terminating that
worker also stops its physics and inference. An old loading attempt must not
publish state into a newer backend selection.

Animation advances explicitly through `Robot.advance()` from the 30 Hz telemetry
hook. `readTelemetry()` returns the cached snapshot without changing time, gaze,
battery, or random demo readings. Gaze and battery use elapsed time; background
gaps integrate at most 0.1 seconds, and E-stop freezes the snapshot.

## Panel layout and preferences

[`layout/panels.ts`](../src/layout/panels.ts) defines the menu order, defaults,
and placement. A stored layout overrides known boolean values only. The
[`layout calculation`](../src/layout/panelSizes.ts) reserves the minimum viewer
and side panel sizes, then distributes remaining space in proportion to each
panel's requested extra size. Only a drag or keyboard resize saves new dimensions.
Resizing starts at the displayed divider and saves only the edited side.
If the other side had to shrink, its displayed size stays fixed during the edit
and its saved size returns when space allows. Loading leaves stored data untouched.
Switching between columns and stacked rows reuses the viewer and keeps its
camera and inspection state. The controls remount after a layout change to release
any active joystick drag. On short screens a scrollable stack leaves enough
space for both sticks unless the user explicitly shrinks the controls.
Each visible side observes its own scroll area
and content so the scroll hint follows changes to the panel list.

## Physical control

After validating the manifest, the worker prepares the MuJoCo scene and ONNX
session in parallel. Three download slots serve scene files and one serves the
policy and its runtime. A scene failure releases any completed ONNX session.

The worker advances ten 2 ms physics steps per 20 ms control tick. Telemetry is
normally published at 30 Hz. Velocity and gaze inputs update targets without
publishing an extra snapshot. Pause, E-stop and other state changes still publish
immediately. Commands received during asynchronous inference take effect at the next
control boundary. Pause and E-stop freeze simulation time, including motion and
gaze interpolation.

| Controller | Motor targets                                                   | ONNX inference           |
| ---------- | --------------------------------------------------------------- | ------------------------ |
| `policy`   | Official model outputs, with the configured motor speed limit   | Runs at the control tick |
| `motion`   | Shared `robot/motions.ts` curves, blended from the entry pose   | Stopped                  |
| `pose`     | Explicit editor targets; untouched joints retain the entry pose | Stopped                  |

Look is a smoothed head-target layer over the current controller. Explicit
head-joint pose edits take precedence. The two antennas are visual joints because
the physical model has no antenna actuators; telemetry for the other 14 joints
comes from MuJoCo.

The UI and worker ignore axis magnitudes up to 0.001 in normalized input units.
Movement above this threshold leaves motion or pose control and seeds the walking
controller from the current physical joint state. It must not restore an older
body pose or stand up a fallen robot. Zero movement input preserves a selected
motion or edited pose. Motion buttons require stopped movement commands.

Reset clears controller history and restores the initial physical state. Center
only changes horizontal position and heading, preserving height, tilt, joint
state, activity, and time. E-stop stays latched across backend changes; releasing
it leaves Physics Simulation paused. Window blur and hidden tabs also pause it.

## Rendering and coordinates

Physical `basePose` uses metres, Z-up coordinates, and a `[w, x, y, z]` quaternion.
[`physicsPose.ts`](../src/components/viewer/physicsPose.ts) converts that pose into
the Three.js scene. Do not apply Animation floor correction to physical telemetry:
contact, height, and falling belong to MuJoCo.

Animation's optional `animationPose` uses the same coordinate convention. Its
[`floorAlignment.ts`](../src/components/viewer/floorAlignment.ts) correction lifts
the rendered CAD feet above the floor and smooths the transition back to idle.
This changes the display root, not recorded joint angles or gait data.

Explode, Lock pose, wireframe, X-ray, colors, and camera controls affect the view.
They must not write joint positions or alter the physical controller. World/body
coordinates also matter for Look targets and contact footprints; the viewer's
coordinate tests cover rotated and tilted robot poses.

[`DuckViewer.tsx`](../src/components/viewer/DuckViewer.tsx) forwards committed React
state to a scene owned by [`createViewer.ts`](../src/components/viewer/createViewer.ts).
Each scene owns its camera, input listeners, animation frames and model loader.
Disposal cancels pending URDF requests and releases STL resources that arrive
after teardown. `robotRig.ts` controls articulation, `robotMeshes.ts` tracks
streamed parts, and `viewerMotion.ts` applies the root transform and foot trail.
[`loadRobot.ts`](../src/components/viewer/loadRobot.ts) parses each STL once per
scene. Repeated parts share vertex buffers and, after the first highlight, edge
geometry. Each instance keeps its own transform, material and highlight state.
Saved colors apply to arriving meshes immediately. Bulk painting becomes available
once the complete link list is known. Paint suspends gaze tracking while keeping
the operator's Look preference. Reset and backend changes clear that preference.

The viewer caps its drawing-buffer pixel ratio at 2. The frame tracker compares
visible pose values when telemetry arrives. Camera, materials, axes, and paint
changes also schedule a draw. Several updates can share a frame. Static views
stop requesting frames once footprint fades and floor transitions finish. WebGL creation or
context loss displays a local retry action while the rest of the app remains
available. Camera presets preserve distance, and explicit camera input takes
precedence over automatic fitting when assets finish loading. Camera reset fits the
current viewport and enables automatic fitting again.

Viewer actions occupy their own toolbar outside the canvas so they do not overlap
camera controls on narrow screens. Camera pads adapt to the actual canvas size
when the side panels resize. Axes and Inspect can open together if both canvas
dimensions exceed 460 CSS pixels. On short canvases an open menu temporarily
hides the camera pads and scrolls independently. The pose editor labels the current angle
separately from an enabled target or a saved, disabled target.

## Reproducibility

[`manifest.json`](../public/simulation/open-duck-v2/manifest.json) records pinned
source revisions, SHA-256 hashes, joint order, and runtime parameters. Its
accompanying [`NOTICE`](../public/simulation/open-duck-v2/NOTICE) describes local
asset changes. Keep these records synchronized when replacing assets. `npm test`
requires a hash record for every runtime file and verifies all file contents,
including the ONNX model. It also checks the recorded Animation data's policy
identity, command scale, joint order, and period against the runtime manifest.

The offline exporter uses `scripts/gait_commands.py` to derive both policy commands
and exported scale metadata from the manifest's command limits. Its dependency-free
Python test changes those limits to catch drift without regenerating gait data.

Unit tests exercise the numeric contract and coordinate transforms. Browser tests
exercise loading and controller transitions, and compare WASM inference/physics
against saved native fixtures. The Pages suite runs the built site under a project
subpath; it excludes the parity test because that test imports source modules from
Vite. Firefox and WebKit smoke tests exercise the production subpath, input, pose
editing, policy auto-start, pause/reset, and backend cleanup. Browser suites run
manually when relevant to a change. CI keeps the Ubuntu build and validation checks,
including model hashes and bundled licenses. Deployment requires the build job to
pass. Windows startup checks remain available locally through `npm test`. See
[CONTRIBUTING.md](../CONTRIBUTING.md#4-verify-before-pushing) for commands.
