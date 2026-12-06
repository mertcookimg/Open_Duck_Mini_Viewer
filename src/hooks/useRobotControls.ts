// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { robot, sendCommand } from "../robot";
import type { BackendKind } from "../robot/backend";
import type { Command, Telemetry } from "../types";
import { usePoseOverrides } from "./usePoseOverrides";
import { useVelocityControl } from "./useVelocityControl";

/** Own operator intent independently of panels, layout and telemetry sampling.
 * Animation applies the pose draft to its display; Physics Simulation sends it to
 * physical motors and always renders actual telemetry. Only explicit reset,
 * mode/motion selection or a sent drive command clears the draft. Disabling
 * the editor retains its values for re-enabling, in either backend.
 */
export function useRobotControls(tele: Telemetry | null) {
  const [backend, setBackend] = useState<BackendKind>(() => robot.getBackend());
  const [switchingBackend, setSwitchingBackend] = useState(false);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const switchId = useRef(0);
  const pose = usePoseOverrides(tele);
  const [lookMode, setLookMode] = useState(false);
  const physics = backend === "physics";
  const estopOn = tele?.mode === "estop";
  const controller = tele?.simulation?.controller ?? "policy";
  const simulationReady =
    !switchingBackend &&
    !simulationError &&
    (tele?.simulation?.state === "paused" || tele?.simulation?.state === "running");
  const canEditPose = !estopOn && (!physics || simulationReady);
  const canDrive =
    !switchingBackend && !estopOn && (!physics || tele?.simulation?.state === "running");

  const releasePoseForDrive = useCallback(() => {
    if (physics) pose.clear();
  }, [physics, pose.clear]);
  const velocity = useVelocityControl(canDrive, releasePoseForDrive);
  const hasDriveInput = velocity.vel.vx !== 0 || velocity.vel.vy !== 0 || velocity.vel.wz !== 0;
  const canPlayMotion =
    !estopOn && (!physics || (simulationReady && tele?.mode !== "walking" && !hasDriveInput));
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
    if (current.backend !== backend) return false;
    return (
      !current.estop &&
      (!physics ||
        current.simulation?.state === "running" ||
        current.simulation?.state === "paused")
    );
  }, [backend, physics]);

  const handleLook = useCallback(
    (target: { yaw_deg: number; pitch_deg: number }) => {
      if (canControlNow()) dispatch({ kind: "look", target });
    },
    [dispatch, canControlNow],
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
    setLookMode(false);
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
    setLookMode(false);
    setSimulationError(null);
    dispatch({ kind: "simulation_reset" });
  };
  const handleMotion = (name: Extract<Command, { kind: "motion" }>["name"]) => {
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
    dispatch({ kind: "estop", engage: !estopOn });
  };
  const handlePoseEnabled = (enabled: boolean) => {
    if (!canEditPose || !canControlNow()) return;
    pose.setEnabled(enabled);
    if (physics) {
      if (enabled) velocity.reset();
      dispatch({ kind: "pose_override", overrides: enabled ? pose.getOverrides() : null });
    }
  };
  const handlePoseOverride = (name: string, angle: number) => {
    if (!canEditPose || !canControlNow()) return;
    pose.setEnabled(true);
    const overrides = pose.setOverride(name, angle);
    if (physics) {
      velocity.reset();
      dispatch({ kind: "pose_override", overrides });
    }
  };
  const handleClearPose = () => {
    if (!canEditPose || !canControlNow()) return;
    pose.clear();
    if (physics) dispatch({ kind: "pose_override", overrides: null });
  };
  const handleCenter = () => dispatch({ kind: "reset_odom" });

  return {
    backend,
    physics,
    switchingBackend,
    simulationError,
    simulationReady,
    estopOn,
    controller,
    canDrive,
    canPlayMotion,
    canEditPose,
    velocity,
    pose,
    effectiveTele,
    lookMode,
    setLookMode,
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
