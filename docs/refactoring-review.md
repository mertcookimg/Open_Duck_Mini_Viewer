# Refactoring review

The initial refactor separated [layout](../src/components/PanelLayout.tsx),
[operator input](../src/hooks/useRobotControls.ts), [the Three.js scene](../src/components/viewer/createViewer.ts),
[animation](../src/robot/Robot.ts) and [physical motor control](../src/simulation/motorController.ts).
See [architecture](architecture.md) for the responsibilities and data flow.

## Ten follow-up passes

| Pass | Finding                                                                             | Change and regression check                                                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | A stacked layout allocated spare height before accounting for the sticks.           | Reserve the controls first. [Layout tests](../tests/panel-settings.test.mjs) fit both panels and the viewer into 390 × 654 CSS pixels below the toolbars.                                                                      |
| 2    | Tabbing through the hex field after resetting a part could repaint it.              | Track edits separately from the current color. [Paint tests](../tests/browser/paint-picking.spec.ts) check untouched and edited fields in both modes.                                                                          |
| 3    | Bulk painting with an incomplete model could drop saved colors.                     | Apply existing colors incrementally but publish the full palette only after loading. [Delay one STL](../tests/browser/viewer-input.spec.ts) and check Random before and after completion.                                      |
| 4    | Loading computed edges for every part before any paint interaction.                 | Create outlines on demand, reuse them and time taps by event timestamps. [Scene tests](../tests/viewer-scene.test.mjs) check allocation and reuse, including later meshes.                                                     |
| 5    | Camera reset reused a fit from an earlier viewport.                                 | Preserve manual views on resize and refit on reset. [Camera tests](../tests/browser/viewer-resilience.spec.ts) inspect the rendered view across portrait and landscape sizes.                                                  |
| 6    | UI, command queue and motors interpreted small stick inputs in different units.     | Apply a shared dead zone before scaling. [Input](../tests/velocity-inputs.test.mjs), [queue](../tests/simulation-commands.test.mjs) and [motor](../tests/simulation-control.test.mjs) tests cover both sides of the threshold. |
| 7    | Each pose slider event remounted the sticks and sent an extra stop.                 | Release input when entering pose control and let the pose command stop the motors. [Worker traffic](../tests/browser/policy-features.spec.ts) confirms consecutive edits stay adjacent.                                        |
| 8    | Adding a motion required editing both a type and a registry.                        | Derive command names, telemetry and buttons from the registry. [Animation tests](../tests/robot-animation.test.mjs) check all six motions and joint limits.                                                                    |
| 9    | A constrained panel resized from its saved size, ignoring the first part of a drag. | Start from displayed bounds and support Home, End and arrow steps. [Panel tests](../tests/browser/panels.spec.ts) shrink an 800 px preference to 356 px on screen, then resize it to 346 px.                                   |
| 10   | Mounting could overwrite stored preferences with a fallback or sanitized value.     | Persist only edits. [Storage tests](../tests/browser/panels.spec.ts) exercise an unrecognized field, the first edit and a rejected write.                                                                                      |

## Maintainability review

This second series of ten passes follows the [design principles](architecture.md#design-principles).
Each pass starts from a change that previously required touching several places or
was difficult to verify.

| Pass | Maintenance risk                                                              | Change and verification                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | A panel could be registered on one side and rendered on the other.            | [The registry](../src/layout/panels.ts) now determines placement and order. TypeScript checks renderer coverage and [layout tests](../tests/panel-settings.test.mjs) check both sides.                  |
| 2    | Camera direction, keyboard shortcut, button and help could disagree.          | [Camera definitions](../src/components/viewer/cameraPreset.ts) supply all four. [Unit tests](../src/components/viewer/physicsPose.test.mjs) check key uniqueness and zoom.                              |
| 3    | The first material's defaults were restored to every slot on a mesh.          | Capture each slot once and keep paint independent of inspection. [Mesh tests](../tests/mesh-capture.test.mjs) use a colorless slot and two different colored materials.                                 |
| 4    | Worker snapshots accepted contradictory pause and E-stop flags.               | Convert one [run state](../src/simulation/runState.ts) into both public fields. [Tests](../tests/simulation-control.test.mjs) cover all three states with and without movement.                         |
| 5    | Timer behavior was tied to the worker and real inference speed.               | [The loop](../src/simulation/controlLoop.ts) accepts a clock and engine. [Deterministic tests](../tests/control-loop.test.mjs) cover input bursts, gaze, loading, pending inference, failure and reset. |
| 6    | The toolbar, pose editor and input handlers repeated availability rules.      | [Shared rules](../src/robot/controlAvailability.ts) drive rendering and live checks. [Tests](../tests/control-availability.test.mjs) cover stale frames, startup failure, pause and E-stop.             |
| 7    | Comparing button and shortcut screenshots also compared the control overlays. | [Camera tests](../tests/browser/viewer-resilience.spec.ts) compare the view matrix used for drawing. They verify a different view first, then the return to each preset.                                |
| 8    | Seven test files wrapped Worker independently, and walking relied on a delay. | [One observer](../tests/support/observeSimulation.ts) ignores replaced workers. [Walking](../tests/browser/walking.spec.ts) verifies forward travel above 6 cm and a return to standing.                |
| 9    | UI and backend interfaces repeated velocity and gaze fields.                  | [Shared payloads](../src/types.ts) document signs and units. Animation checks command coverage. Input, gaze and gait tests cover bounds and invalid data.                                               |
| 10   | Type checking omitted Playwright and build configuration.                     | [TypeScript](../tsconfig.json) now checks those files too. This caught an optional antenna angle and an incorrect assumption about the DOM node returned for a style tag.                               |

## Verification scope

[Contributor instructions](../CONTRIBUTING.md#4-verify-before-pushing) list the commands.
Chrome covers browser interactions, including touch emulation and narrow, landscape
and desktop layouts. The production suite serves the project under its Pages
subpath locally. Firefox and WebKit cover startup, controls and backend
transitions. Screen sizes and touch input are simulated. Physical phone GPU
performance, battery use and native mobile browser behavior remain unmeasured.
