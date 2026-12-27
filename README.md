# Open_Duck_Mini_Viewer 🤖

[![Author](https://img.shields.io/badge/author-%40mertcookimg-blue?logo=github)](https://github.com/mertcookimg)
[![License](https://img.shields.io/badge/license-Apache--2.0-green)](LICENSE)
[![CI](https://github.com/mertcookimg/Open_Duck_Mini_Viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/mertcookimg/Open_Duck_Mini_Viewer/actions/workflows/ci.yml)

**IEEE Spectrum Video Friday**,
[Open Duck Mini Viewer has been featured on IEEE Spectrum Video Friday, “Your weekly selection of awesome robot videos”!!!](https://spectrum.ieee.org/video-friday-robotic-hand-dexterity)

A **browser-only** GUI for the [Open Duck Mini V2](https://github.com/apirrone/Open_Duck_Mini)
bipedal duck robot. Explore its poses and CAD in **Animation** mode, or run the
official pretrained walking policy with MuJoCo physics in **Physics Simulation**
mode — all in the browser, no Python, training, or hardware required.

![Open Duck Mini walks forward, turns, and stops in Physics Simulation.](docs/demo.gif)

> 🌐 **Live demo:** https://mertcookimg.github.io/Open_Duck_Mini_Viewer/
> _Published from `main` after GitHub Actions checks pass._

---

## What you can do

|                                  Track joint angles during a dance                                  |                               Turn and tilt the head in Pose Editor                               |
| :-------------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------------: |
| ![Joint Trends plots the leg, head, and antenna angles as the robot dances.](docs/joint-trends.gif) |   ![Dragging the yaw and roll sliders turns and tilts the robot's head.](docs/pose-editor.gif)    |
|                                   **Follow the cursor with Look**                                   |                             **Recolour individual parts with Paint**                              |
|                  ![The robot turns its head to follow the pointer.](docs/look.gif)                  | ![Paint changes the head and body colours, then Reset all restores the defaults.](docs/paint.gif) |
|                                 **Separate CAD parts with Explode**                                 |                               **Compare wireframe and X-ray views**                               |
|   ![The Explode slider separates the parts and brings them back together.](docs/cad-explode.gif)    |   ![The view switches from solid to wireframe and X-ray as the camera rotates.](docs/x-ray.gif)   |

- 🕹 **Drive it** with the two side-by-side joysticks or `WASD` / `QE`
- 🦆 **Physics Simulation** — run the pretrained ONNX policy with simulated ground contact
- 🎬 **Trigger motions** — `home`, `stand`, `bow`, `wave`, `headbang`, `dance`
- 🎚 **Pose-edit any joint** with sliders, grouped by body part — just
  drag and the override mode flips on automatically
- 🎨 **Paint any part** in 3D — click parts on the model to recolour
  them, or hit `🎲 Random` for a colourful palette in one click
- 🔍 **Inspect the CAD** — explode parts, wireframe, X-ray
- 📈 **Watch live joint angles** as scrolling sparklines
- 🚨 **E-stop** at the top of the control panel
- 🛞 **Toggle axes** (world / body / per-joint) for debugging
- 🪟 **Resize the layout** by dragging a divider or focusing it with `Tab` and using the arrow keys. Hold `Shift` for larger steps, or use `Home` and `End` for the minimum and maximum sizes. Narrow screens stack the panels. Short landscape screens keep the controls beside the viewer when there is room.

Animation mode uses compact curves recorded from the official walking policy for its gait,
plus pose/motion tools and illustrative telemetry. Physics Simulation derives joint angles, body pose,
IMU, and foot contacts from MuJoCo; its battery/system panel identifies readings
that the physical model does not provide. Both modes are fully client-side and can be hosted on static
GitHub Pages, with no backend server.

## Animation gait

Animation blends **27 recorded command profiles** from the official policy.
Each profile fits five Fourier harmonics to actual simulated joint positions,
body height, roll, and pitch, with a fixed **0.54-second** walking period.
Mean translation/turning velocity and foot-contact phases also come from the logs.
Gait sampling uses JSON lookup, interpolation, arithmetic, and `sin` / `cos`;
Animation loads no MuJoCo or ONNX runtime and starts no physics worker.
The viewer checks the actual CAD foot vertices and lifts the rendered body only
when a foot would pass below the floor. This lightweight display correction
preserves the joint motion and body tilt without adding a physics simulation.

The [sampler](src/robot/gaitSampler.ts) reads the compact
[curve data](src/robot/data/officialGait.json). At the recorded command points,
the fitted joints differ from the stored
[held-out native cycles](tests/fixtures/animation-gait-reference.json) by **0.29° RMS**
overall and **2.85° maximum**. Partial and combined inputs interpolate neighboring
profiles. These are steady-walking approximations after warmup; balance, collisions,
and command-history-dependent starts/stops require Physics Simulation mode.

## Physics Simulation

Select **Physics Simulation**. It starts automatically when loading finishes.
Use `W` / `S` for forward/backward, `A` / `D` for lateral commands, and `Q` / `E`
for turning, or use the on-screen joysticks. The model and WASM runtimes load only
when this mode is selected. Both modes provide the same pose, gaze, appearance,
inspection, camera, and layout tools.

- **Pause / Resume** optionally freezes or resumes the walking simulation or motion.
  Releasing movement controls sends zero velocity while the policy keeps balancing.
- **stand, home, bow, wave, headbang, and dance** are available when stopped and
  disabled while driving. They reuse Animation's motion curves as motor targets,
  with a gradual entry and motor speed limit. MuJoCo keeps simulating gravity,
  contact, and the actual joint response; ONNX inference stops during the motion.
  A motion can lose balance and fall. The two antennas are visual animation only,
  because the bundled physical model has no antenna actuators.
- Movement input during a motion immediately returns control to the walking model
  from the current physical state, without restoring or teleporting the robot.
  No separate Start or return-to-walking button is needed.
- **Pose Editor** sliders automatically enter physical pose control, stop movement
  commands, and pause ONNX inference. Edited joints follow the slider targets;
  other joints hold their entry pose. Physics continues, so the robot can fall.
  Movement controls, disabling the editor, or clearing edits returns to the
  walking model from the current state. Selecting a motion also clears pose edits.
- **Look** physically turns the head toward the cursor during walking, motions,
  or pose editing. On a touchscreen, tap or drag with one finger to look and use
  two fingers to pan or zoom. Paint pauses Look until you choose Done or press
  `Esc`. Explicit head-joint edits take precedence over gaze.
- **Center** brings the robot back to the grid origin and resets its heading while
  preserving body height, tilt, joint angles, current activity, and simulation time.
  It also works while paused or E-stopped; it does not stand up a fallen robot.
- **Inspect** supports Explode, its animation loop, Lock pose, wireframe, X-ray,
  and the same axes and camera controls as Animation. Axes and Inspect can stay
  open together when the 3D view has enough room. Explode and pose lock affect
  only the CAD view. The physical robot keeps moving until paused.
- **Reset simulation** restores the starting pose, clears velocity and policy
  history, clears motions, pose edits, and gaze, and automatically restarts walking control. Use it
  to recover after a fall.
- **E-stop** freezes the simulation and clears velocity. Releasing it leaves the
  current activity paused until explicitly resumed.
- Losing window focus or hiding the tab also pauses the current activity. Resume
  and provide fresh movement input when returning.
- Painting, panel visibility, layout resizing, and joint telemetry are available
  in both modes. All 16 joints can be edited and displayed; the two antennas are
  visual only. Battery, system load, and motor temperature are not simulated,
  so those readings remain unavailable rather than showing Animation's demo values.

The bundled policy is the official `BEST_WALK_ONNX_2.onnx` from
[Open Duck Mini](https://github.com/apirrone/Open_Duck_Mini), using the inference
contract and scene from [Open Duck Playground](https://github.com/apirrone/Open_Duck_Playground).
[The manifest](public/simulation/open-duck-v2/manifest.json) pins source revisions,
file hashes, joint order, and control settings; see the accompanying
[NOTICE](public/simulation/open-duck-v2/NOTICE) for provenance.

MuJoCo and ONNX inference run in a Web Worker, with 2 ms physics steps and 50 Hz
policy updates. A modern browser with WebGL, Web Workers, and WebAssembly SIMD is
required. ONNX uses single-threaded WASM, so deployment does not require special
cross-origin isolation headers. The speed indicator shows simulation time per
real second; slower devices may run below 1×. Physical phone performance has not
been measured.

The native reference passed 20-second and 60-second sequences of zero, forward,
turn, and stop commands without falling. Browser WASM also passed the 20-second
sequence; ONNX outputs on the saved native observations differed by at most
`3e-7`, and reset reproduced the initial physics step. The browser tests cover
lazy loading, retry/cancellation, E-stop, pause/resume, narrow touch layout,
control-loop timing, and the production GitHub Pages subpath.
These browser suites are run manually when relevant to a change; regular CI keeps
the unit, build, model-integrity, and license checks. See
[Contributing](CONTRIBUTING.md#4-verify-before-pushing) for the test commands.

The policy's response depends on command history: a lateral command applied from
reset can produce walking, while the same command after settling at zero may
barely move the robot, including in native MuJoCo. Commanded speed is not a
guarantee of actual speed.

---

## Quick start

You only need [Node.js](https://nodejs.org/) 24.22.1 or newer (use the latest 24.x LTS).
Use a modern browser (Chrome 111+, Safari 16.4+, or Firefox 128+) for Tailwind CSS 4.
Start with one command:

### Windows (PowerShell)

```powershell
# First time only — allow scripts to run
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned

.\scripts\start-all.ps1
```

### Linux / macOS / WSL

```bash
chmod +x scripts/*.sh        # first time only
./scripts/start-all.sh
```

Both scripts install the locked dependencies when needed and open
http://localhost:5173 in your browser. Add `--no-browser` (`-NoBrowser` on
PowerShell) to skip the auto-open. The server stays in the current terminal;
press Ctrl+C to stop it. Port 5173 must be available.

### Don't have Node.js?

Grab the LTS from [nodejs.org](https://nodejs.org/), or use your package
manager:

```bash
# Ubuntu / Debian / WSL
curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo bash -
sudo apt-get install -y nodejs

# macOS (Homebrew)
brew install node

# Windows (winget)
winget install OpenJS.NodeJS.LTS
```

Then re-run the start script above. Verify with `node -v` and `npm -v`.

---

## Want to extend it?

See the [design principles](docs/architecture.md#design-principles) for state ownership,
command changes and test strategy.

| Goal                                    | Where to look                                                                                                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Add a new motion                        | Add its keyframes to `specs` in [`motions.ts`](src/robot/motions.ts). The command type and buttons follow the registry.                                            |
| Tune joint limits or home pose          | [`src/robot/joints.ts`](src/robot/joints.ts)                                                                                                                       |
| Tweak the animation gait                | [`gaitSampler.ts`](src/robot/gaitSampler.ts), [`animationGait.ts`](src/robot/animationGait.ts), and [`export-animation-gait.py`](scripts/export-animation-gait.py) |
| Change the Physics Simulation runtime   | [`src/simulation/`](src/simulation/) and [`manifest.json`](public/simulation/open-duck-v2/manifest.json)                                                           |
| Add a new GUI panel                     | Set its area, label and default in [`panels.ts`](src/layout/panels.ts). Add its typed renderer to [`App.tsx`](src/App.tsx).                                        |
| Change paint presets / random palette   | [`PaintToolbar.tsx`](src/components/PaintToolbar.tsx) (`PRESETS`) and [`paint.ts`](src/paint.ts) (`randomVibrantHex`)                                              |
| Tune layout min/max sizes or breakpoint | [`panelSizes.ts`](src/layout/panelSizes.ts) and [`PanelLayout.tsx`](src/components/PanelLayout.tsx)                                                                |
| Change camera presets                   | Edit [`cameraPreset.ts`](src/components/viewer/cameraPreset.ts). Buttons, shortcuts and help follow the definition.                                                |
| Change when controls are available      | Review [`controlAvailability.ts`](src/robot/controlAvailability.ts) and [physical transitions](src/simulation/runState.ts).                                        |
| Change simulation timing                | [`controlLoop.ts`](src/simulation/controlLoop.ts) and [its clock tests](tests/control-loop.test.mjs)                                                               |

## Tech stack

- [Vite](https://vitejs.dev/) + [React](https://react.dev/) + TypeScript
- [three.js](https://threejs.org/) + [urdf-loader](https://github.com/gkjohnson/urdf-loaders/tree/main/javascript) for the 3D viewer
- [MuJoCo](https://github.com/google-deepmind/mujoco) WASM + [ONNX Runtime Web](https://onnxruntime.ai/docs/get-started/with-javascript/web.html) for Physics Simulation mode
- [Tailwind CSS](https://tailwindcss.com/) for styling

---

## Repository layout

```
public/assets/open_duck_mini_v2/   URDF + STL meshes (Apache-2.0)
public/simulation/open-duck-v2/   pinned ONNX + MuJoCo scene, meshes, manifest, notices
src/
├── App.tsx                       composition root
├── types.ts                      shared types
├── layout/                       panel registry, visibility presets and responsive sizing
├── paint.ts                      color validation and random palette
├── robot/                        in-browser robot model
│   ├── Robot.ts                  Animation clock, commands and telemetry
│   ├── animationGait.ts          gait transitions and odometry
│   ├── gaitSampler.ts            pure JS sampling of recorded official gait
│   ├── data/officialGait.json     compact offline-fitted gait curves
│   ├── joints.ts                 joint defs + home pose
│   ├── motions.ts · gaze.ts      keyframes and gaze shared with Physics Simulation
│   ├── backend.ts                Animation / Physics Simulation mode selection
│   └── api.ts · index.ts         public surface
├── simulation/                   Worker, MuJoCo engine, ONNX policy, joint mapping
├── hooks/                        telemetry, robot controls, paint and stored preferences
└── components/
    ├── PanelLayout · ViewerPanel responsive layout and viewer tools
    ├── viewer/                   three.js + URDF subsystem (raycaster pick + outline overlays)
    ├── SimulationPanel · ControlPanel · Joystick · PoseEditorPanel
    ├── JointTable · JointTrendPanel · ImuPanel · BatteryGauge
    ├── PaintToolbar · ColorPanel · LinkPicker
    ├── StatusBar · PanelVisibilityPicker · Resizer
    └── Help · Loading
scripts/                          setup / start-all / start-frontend (PS + Bash)
scripts/simulation-reference.py  optional native Python walking reference
scripts/export-animation-gait.py offline native-log extraction and curve fitting
tests/                            policy fixtures, unit and browser tests
.github/workflows/ci.yml          checks + GitHub Pages deploy (only when checks pass)
```

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, required checks, and pull request
guidance. [Architecture](docs/architecture.md) describes backend ownership,
physical controller transitions, and coordinate conventions. Start with the
[extension guide](#want-to-extend-it) to find the code for a specific feature.

### Native references and gait data

Python is optional for running the app. To reproduce the native reference or
regenerate the recorded Animation curves, install dependencies in a separate environment:

```bash
python -m pip install mujoco==3.10.0 onnxruntime==1.31.1 numpy
python scripts/simulation-reference.py --duration 60
```

To regenerate Animation's recorded curves and reference fixture, use that same
environment, then format the generated JSON:

```bash
python scripts/export-animation-gait.py
npx prettier --write src/robot/data/officialGait.json tests/fixtures/animation-gait-reference.json
```

The exporter derives command scales from the runtime manifest, applies each command
from reset, discards ten warmup cycles, fits eight cycles, and checks four held-out
cycles. Normal Animation playback uses the bundled numeric data and does not require
Python or a model runtime. `npm test` verifies bundled asset hashes and recorded gait
metadata; `python -B tests/test_gait_commands.py` checks the exporter command mapping
without installing those native dependencies or regenerating assets.

---

## Analytics and privacy

The official live demo uses Google Analytics 4 to understand aggregate usage,
such as page views and general usage patterns, and to help improve the project.
Analytics is enabled only on the official GitHub Pages site; local development
and forked deployments do not send data to this project's GA4 property.

---

## License

The original source code of this viewer is licensed under [Apache-2.0](LICENSE).
Third-party components and assets retain their respective upstream license terms.

Runtime dependency licenses, copyright notices, and third-party notices are
included in [`public/licenses/THIRD-PARTY-NOTICES.txt`](public/licenses/THIRD-PARTY-NOTICES.txt)
and copied into the built site. The original documents and their source metadata
are kept in [`third_party/`](third_party/).

The bundled CAD assets under `public/assets/open_duck_mini_v2/` are
redistributed under their original Apache-2.0 license — see
[`public/assets/open_duck_mini_v2/LICENSE`](public/assets/open_duck_mini_v2/LICENSE)
and [`NOTICE`](NOTICE).

The walking policy (`policy.onnx`) retains the Apache-2.0 license of its
Open_Duck_Mini source. Sources, revisions, and local changes for the policy and
the separate Open_Duck_Playground simulation assets are recorded in
[`public/simulation/open-duck-v2/NOTICE`](public/simulation/open-duck-v2/NOTICE).
The `LICENSE` in that directory reproduces the policy's upstream license.

## Credits

- 🤖 **Robot CAD:** [apirrone/Open_Duck_Mini](https://github.com/apirrone/Open_Duck_Mini)
- ⚙️ **Joint limits / home pose:** [Open_Duck_Mini_Runtime](https://github.com/apirrone/Open_Duck_Mini_Runtime) and [Open_Duck_Playground](https://github.com/apirrone/Open_Duck_Playground)
