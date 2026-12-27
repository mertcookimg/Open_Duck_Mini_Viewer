// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useRef, useState } from "react";
import { robot, sendCommand } from "../robot";
import { controlAvailability } from "../robot/controlAvailability";
import { canUseShortcut } from "../keyboard";
import { composeVelocity, isMoving } from "./velocityInputs";
import type { Velocity } from "../types";

const ZERO: Velocity = { vx: 0, vy: 0, wz: 0 };
const SEND_INTERVAL_MS = 50;
const DRIVE_KEYS = new Set(["w", "a", "s", "d", "q", "e"]);

function sameVelocity(a: Velocity, b: Velocity) {
  return a.vx === b.vx && a.vy === b.vy && a.wz === b.wz;
}

/**
 * Owns the operator's velocity command: WASD/QE keyboard input plus the
 * on-screen joysticks. Start/stop edges are immediate so short taps survive;
 * continuous direction/speed changes are rate-limited to 20 Hz.
 *
 * Lives at the App level (not inside ControlPanel) so hiding or remounting
 * the operator panel can never strand the robot walking on a stale command.
 */
export function useVelocityControl(
  enabled = true,
  onMovement?: () => void,
): {
  vel: Velocity;
  onMove: (x: number, y: number) => void;
  onTurn: (x: number, y: number) => void;
  reset: () => void;
  cancelForPose: () => void;
  hasInput: () => boolean;
  inputEpoch: number;
} {
  const [vel, setVel] = useState<Velocity>(ZERO);
  const [inputEpoch, setInputEpoch] = useState(0);
  const velRef = useRef<Velocity>(ZERO);
  const lastSent = useRef<Velocity>(ZERO);
  const enabledRef = useRef(enabled);
  const keys = useRef(new Set<string>());
  const moveInput = useRef({ x: 0, y: 0 });
  const turnInput = useRef(0);
  enabledRef.current = enabled;
  const onMovementRef = useRef(onMovement);
  onMovementRef.current = onMovement;
  const hasInput = useCallback(() => isMoving(velRef.current), []);
  const acceptsInput = useCallback(() => {
    if (!enabledRef.current) return false;
    return controlAvailability(robot.getControlState()).canDrive;
  }, []);

  const sendVelocity = useCallback((next: Velocity) => {
    if (isMoving(next) && !isMoving(lastSent.current)) onMovementRef.current?.();
    lastSent.current = next;
    void sendCommand({ kind: "velocity", ...next }).catch(() => {
      // Backend failures are surfaced by its telemetry/status panel.
    });
  }, []);

  const updateVelocity = useCallback(
    (next: Velocity) => {
      if (sameVelocity(velRef.current, next)) return;
      const changedMotion = isMoving(velRef.current) !== isMoving(next);
      velRef.current = next;
      setVel(next);
      if (changedMotion) sendVelocity(next);
    },
    [sendVelocity],
  );
  const recompute = useCallback(() => {
    updateVelocity(composeVelocity(keys.current, moveInput.current, turnInput.current));
  }, [updateVelocity]);

  const clearInput = useCallback(
    (sendStop: boolean) => {
      keys.current.clear();
      moveInput.current = { x: 0, y: 0 };
      turnInput.current = 0;
      velRef.current = ZERO;
      setVel(ZERO);
      lastSent.current = ZERO;
      // Remount the sticks to release any pointer drag swallowed by a tab
      // switch or a mode change. Both keyboard and touch require fresh input.
      setInputEpoch((epoch) => epoch + 1);
      if (sendStop) sendVelocity(ZERO);
    },
    [sendVelocity],
  );
  const reset = useCallback(() => clearInput(true), [clearInput]);
  // The physical pose command already stops the motors. Interleaving a stop
  // with each slider update would prevent the worker from merging edits.
  const cancelForPose = useCallback(() => clearInput(false), [clearInput]);
  const releaseFocus = useCallback(() => {
    const hasDrive =
      keys.current.size > 0 || isMoving(velRef.current) || isMoving(lastSent.current);
    // A zero velocity command cancels an animation motion. Losing focus
    // should stop active driving while preserving an independently playing
    // stand/wave/etc. motion when no drive input needs to be stopped.
    clearInput(hasDrive);
  }, [clearInput]);

  useEffect(() => {
    // Only clear on disable. Clearing again in the enable effect could erase
    // a fresh key/pointer event received after the enabled UI was committed.
    // Mode changes, Pause/Resume and Reset also clear input in their handlers.
    if (!enabled) reset();
  }, [enabled, reset]);

  // One long-lived sender. It reads the latest velocity from a ref, so
  // continuous joystick drags (a new value every pointermove) are throttled
  // to 20 Hz instead of starving the timer.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!acceptsInput()) return;
      const cur = velRef.current;
      if (sameVelocity(cur, lastSent.current)) return;
      sendVelocity(cur);
    }, SEND_INTERVAL_MS);
    return () => {
      window.clearInterval(id);
      // Soft-stop on teardown so the robot never keeps a stale command.
      sendVelocity(ZERO);
    };
  }, [sendVelocity, acceptsInput]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!DRIVE_KEYS.has(key) || e.repeat || !canUseShortcut(e) || !acceptsInput()) return;
      keys.current.add(key);
      recompute();
    };
    // keyup is never filtered: if focus moved into an input mid-press, the
    // release must still be seen or the robot walks forever.
    const up = (e: KeyboardEvent) => {
      if (!keys.current.delete(e.key.toLowerCase())) return;
      recompute();
    };
    // Alt-tab away swallows the keyup — treat losing focus as all-keys-up.
    const onVisibility = () => {
      if (document.hidden) releaseFocus();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", releaseFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", releaseFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [releaseFocus, recompute, acceptsInput]);

  const onMove = useCallback(
    (x: number, y: number) => {
      if (!acceptsInput()) return;
      moveInput.current = { x, y };
      recompute();
    },
    [recompute, acceptsInput],
  );
  const onTurn = useCallback(
    (x: number, _y: number) => {
      if (!acceptsInput()) return;
      turnInput.current = x;
      recompute();
    },
    [recompute, acceptsInput],
  );

  return { vel, onMove, onTurn, reset, cancelForPose, hasInput, inputEpoch };
}
