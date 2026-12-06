# Architecture

The app is a static React/Three.js site with two robot backends. Commands and
telemetry use the shared types in [`src/types.ts`](../src/types.ts). The UI sends
commands through [`src/robot`](../src/robot); it does not drive the physics clock.

## Responsibilities

| Area                                           | Responsibility                                                                                                              |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `App.tsx` and `hooks/useRobotControls.ts`      | Compose panels and coordinate input, pose drafts, and backend selection. Other hooks retain preferences and read telemetry. |
| `robot/backend.ts`                             | Own the selected backend, terminate replaced workers, and preserve E-stop across mode changes.                              |
| `robot/Robot.ts` and `gaitSampler.ts`          | Produce lightweight Animation poses from recorded curves and shared motions.                                                |
| `simulation/SimulationRobot.ts`                | Adapt worker messages to telemetry; handle loading, failure, disposal, and browser focus loss.                              |
| `simulation/worker.ts`                         | Serialize commands at control boundaries and schedule the fixed physics loop.                                               |
| `simulation/commandQueue.ts` and `manifest.ts` | Preserve command ordering while coalescing repeated input, and validate the runtime asset contract.                         |
| `simulation/engine.ts`                         | Own MuJoCo/ONNX resources and physical controller state.                                                                    |
| `simulation/policy.ts` and `modelMap.ts`       | Encode the official observation/action contract and resolve named model joints, actuators, and sensors.                     |
| `components/viewer/`                           | Render telemetry and presentation-only inspection/appearance tools.                                                         |

Animation reads the bundled gait JSON and never starts a worker or downloads ONNX
or WASM assets. Physics Simulation creates one worker when selected; terminating that
worker also stops its physics and inference. An old loading attempt must not
publish state into a newer backend selection.

Animation advances explicitly through `Robot.advance()` from the 30 Hz telemetry
hook. `readTelemetry()` returns the cached snapshot without changing time, gaze,
battery, or random demo readings. Gaze and battery use elapsed time; background
gaps integrate at most 0.1 seconds, and E-stop freezes the snapshot.

## Physical control

The worker advances ten 2 ms physics steps per 20 ms control tick. Telemetry is
normally published at 30 Hz; pointer messages and UI renders must not add control
ticks. Commands received during asynchronous inference take effect at the next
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

Nonzero movement input leaves motion or pose control and seeds the walking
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

The viewer caps its drawing-buffer pixel ratio at 2. A lightweight frame check
compares rendered pose values and skips CAD updates and GPU drawing when the view
is unchanged. Camera, materials, axes, and paint changes invalidate the view;
footprint fades and floor transitions continue until complete. WebGL creation or
context loss displays a local retry action while the rest of the app remains
available. Camera presets preserve distance, and explicit camera input takes
precedence over automatic fitting when assets finish loading.

Viewer actions occupy their own toolbar outside the canvas so they do not overlap
camera controls on narrow screens. The pose editor labels the current angle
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
