// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { robot, sendCommand, type BackendKind, type MotionName } from "../robot";
import { controlAvailability } from "../robot/controlAvailability";
import { isMoving } from "./velocityInputs";
import type { Command, LookTarget, Telemetry } from "../types";
import { usePoseOverrides } from "./usePoseOverrides";
import { useVelocityControl } from "./useVelocityControl";

/** Own operator intent independently of panels, layout and telemetry sampling.
 * Animation applies the pose draft to its display; Physics Simulation sends it to
 * physical motors and always renders actual telemetry. Only explicit reset,
 * mode/motion selection or a sent drive command clears the draft. Disabling
 * the editor retains its values for re-enabling, in either backend.
 */
export function useRobotControls(tele: Telemetry | null, painting: boolean) {
  const [backend, setBackend] = useState<BackendKind>(() => robot.getBackend());
  const [switchingBackend, setSwitchingBackend] = useState(false);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const switchId = useRef(0);
  const pose = usePoseOverrides(tele);
  const [lookRequested, setLookRequested] = useState(false);
  const availability = controlAvailability({
    backend,
    estop: tele?.mode === "estop",
    simulation: tele?.simulation,
    switching: switchingBackend,
    error: simulationError,
  });
  const { physics, canDrive, canEditPose } = availability;
  // Paint suspends gaze. A reset or backend switch still clears the request.
  const lookMode = lookRequested && !painting && canEditPose;

  const releasePoseForDrive = useCallback(() => {
    if (physics) pose.clear();
  }, [physics, pose.clear]);
  const velocity = useVelocityControl(canDrive, releasePoseForDrive);
  const hasDriveInput = isMoving(velocity.vel);
  const canPlayMotion = canEditPose && (!physics || (tele?.mode !== "walking" && !hasDriveInput));
  const effectiveTele = useMemo(
    () => (physics ? tele : pose.apply(tele)),
    [physics, pose.apply, tele],
  );

  const reportError = useCallback((error: unknown) => {
    setSimulationError(error instanceof Error ? error.message : String(error));
  }, []);
  const dispatch = useCallback(
    (command: Command) => {
      void sendCommand(command).catch(reportError);
    },
    [reportError],
  );
  // Handler closures can precede the next React render/telemetry poll. Check
  // the live backend too so queued events cannot edit after E-stop or a switch.
  const canControlNow = useCallback(() => {
    const current = robot.getControlState();
    return current.backend === backend && controlAvailability(current).canEditPose;
  }, [backend]);

  const handleLook = useCallback(
    (target: LookTarget) => {
      if (lookMode && canControlNow()) dispatch({ kind: "look", target });
    },
    [dispatch, canControlNow, lookMode],
  );
  useEffect(() => {
    if (!lookMode) dispatch({ kind: "look", target: null });
  }, [lookMode, dispatch]);

  const handleBackendChange = (next: BackendKind) => {
    // Consult the backend itself: two clicks can precede a React render.
    const current = robot.getControlState();
    if (next === current.backend && !simulationError && current.simulation?.state !== "error")
      return;
    const request = ++switchId.current;
    velocity.reset();
    pose.clear();
    setLookRequested(false);
    setSimulationError(null);
    setBackend(next);
    setSwitchingBackend(true);
    void robot.setBackend(next).then(
      () => {
        if (request === switchId.current) setSwitchingBackend(false);
      },
      (error: unknown) => {
        if (request !== switchId.current) return;
        reportError(error);
        setSwitchingBackend(false);
      },
    );
  };
  const handleSimulationPause = (paused: boolean) => {
    velocity.reset();
    setSimulationError(null);
    dispatch({ kind: "simulation_pause", paused });
  };
  const handleSimulationReset = () => {
    velocity.reset();
    pose.clear();
    setLookRequested(false);
    setSimulationError(null);
    dispatch({ kind: "simulation_reset" });
  };
  const handleMotion = (name: MotionName) => {
    // Check before resetting input, including held keys ahead of telemetry.
    if (
      !canPlayMotion ||
      !canControlNow() ||
      (physics && (velocity.hasInput() || robot.readTelemetry().mode === "walking"))
    )
      return;
    velocity.reset();
    if (physics) pose.clear();
    setSimulationError(null);
    dispatch({ kind: "motion", name });
  };
  const handleEstop = () => {
    velocity.reset();
    dispatch({ kind: "estop", engage: !availability.estopOn });
  };
  const applyPose = (overrides: Record<string, number> | null) => {
    pose.setEnabled(overrides !== null);
    if (!physics) return;
    if (overrides && (!pose.enabled || velocity.hasInput())) velocity.cancelForPose();
    dispatch({ kind: "pose_override", overrides });
  };
  const handlePoseEnabled = (enabled: boolean) => {
    if (canEditPose && canControlNow()) applyPose(enabled ? pose.getOverrides() : null);
  };
  const handlePoseOverride = (name: string, angle: number) => {
    // A slider edit enables the draft and sends exactly one complete target.
    if (canEditPose && canControlNow()) applyPose(pose.setOverride(name, angle));
  };
  const handleClearPose = () => {
    if (!canEditPose || !canControlNow()) return;
    pose.clear();
    if (physics) dispatch({ kind: "pose_override", overrides: null });
  };
  const handleCenter = () => dispatch({ kind: "reset_odom" });

  return {
    availability,
    canPlayMotion,
    velocity,
    pose,
    effectiveTele,
    lookMode,
    setLookRequested,
    handleBackendChange,
    handleSimulationPause,
    handleSimulationReset,
    handleMotion,
    handleEstop,
    handlePoseEnabled,
    handlePoseOverride,
    handleClearPose,
    handleLook,
    handleCenter,
  };
}

export type RobotControls = ReturnType<typeof useRobotControls>;
