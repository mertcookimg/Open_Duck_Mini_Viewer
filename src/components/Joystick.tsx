// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState, type PointerEvent } from "react";

const KNOB_PERCENT = 36;
const TRAVEL_PERCENT = (100 - KNOB_PERCENT) / 2;

function clampStick(x: number, y: number) {
  const scale = Math.max(1, Math.hypot(x, y));
  return { x: x / scale, y: y / scale };
}

interface Props {
  onChange: (x: number, y: number) => void; // x,y in [-1,1]
  label: string;
  value: { x: number; y: number };
  disabled: boolean;
}

/** Touch / mouse joystick. (0,0) is centred; positive y is "up". */
export function Joystick({ onChange, label, value, disabled }: Props) {
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const activePointer = useRef<number | null>(null);

  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Report only user-driven changes. Emitting on mount would clobber a
  // keyboard-held velocity whenever the panel remounts.
  const emit = (next: { x: number; y: number }) => {
    setPos(next);
    onChangeRef.current(next.x, next.y);
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointer.current !== event.pointerId) return;
    activePointer.current = null;
    emit({ x: 0, y: 0 });
  };

  // Unmounting mid-drag (panel hidden, layout breakpoint) never delivers a
  // pointerup — centre the stick so the robot doesn't keep walking.
  useEffect(
    () => () => {
      if (activePointer.current !== null) onChangeRef.current(0, 0);
    },
    [],
  );

  const updateFromEvent = (event: PointerEvent<HTMLDivElement>) => {
    // Normalize against the visible well, including during a panel resize.
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    const x = (2 * (event.clientX - left)) / width - 1;
    const y = 1 - (2 * (event.clientY - top)) / height;
    emit(clampStick(x, y));
  };

  // While idle, mirror the external value (clamped to the unit circle so a
  // W+A diagonal doesn't push the knob outside the well).
  const shown = activePointer.current === null ? clampStick(value.x, value.y) : pos;

  return (
    <div
      role="group"
      aria-label={label}
      aria-disabled={disabled}
      className={`flex w-full min-w-0 max-sm:max-w-32 flex-col items-center gap-1 select-none ${disabled ? "opacity-40" : ""}`}
    >
      <div className="text-[11px] uppercase text-slate-400">{label}</div>
      <div
        className={`relative aspect-square w-full max-w-[160px] rounded-full bg-slate-800 border border-slate-700 touch-none ${
          disabled ? "pointer-events-none" : ""
        }`}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0 || activePointer.current !== null) return;
          activePointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromEvent(e);
        }}
        onPointerMove={(e) => {
          if (!disabled && activePointer.current === e.pointerId) updateFromEvent(e);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      >
        <div className="absolute inset-1/2 w-px h-full -translate-x-1/2 -translate-y-1/2 bg-slate-700" />
        <div className="absolute inset-1/2 h-px w-full -translate-x-1/2 -translate-y-1/2 bg-slate-700" />
        <div
          className="absolute rounded-full bg-duck-500 shadow-lg"
          style={{
            width: `${KNOB_PERCENT}%`,
            height: `${KNOB_PERCENT}%`,
            left: `${(1 + shown.x) * TRAVEL_PERCENT}%`,
            top: `${(1 - shown.y) * TRAVEL_PERCENT}%`,
            transition: activePointer.current !== null ? "none" : "all 0.15s ease-out",
          }}
        />
      </div>
      <div className="text-[10px] tabular-nums text-slate-400">
        {shown.x.toFixed(2)}, {shown.y.toFixed(2)}
      </div>
    </div>
  );
}
