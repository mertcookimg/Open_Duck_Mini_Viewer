// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState, type PointerEvent } from "react";

interface Props {
  size?: number;
  onChange: (x: number, y: number) => void; // x,y in [-1,1]
  label?: string;
  /**
   * External stick position (e.g. keyboard-driven velocity). While the user
   * is not dragging, the knob renders at this position so on-screen and
   * keyboard control stay visually in sync. Ignored mid-drag.
   */
  value?: { x: number; y: number };
  /** Grey out and ignore pointer input (e.g. while e-stopped). */
  disabled?: boolean;
}

/** Touch / mouse joystick. (0,0) is centred; positive y is "up". */
export function Joystick({ size = 160, onChange, label, value, disabled = false }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const activePointer = useRef<number | null>(null);

  const radius = size / 2;
  const knobR = size * 0.18;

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

  const updateFromEvent = (clientX: number, clientY: number) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dx = clientX - (rect.left + radius);
    const dy = clientY - (rect.top + radius);
    const r = Math.min(Math.hypot(dx, dy), radius);
    const a = Math.atan2(dy, dx);
    const cx = (Math.cos(a) * r) / radius;
    const cy = (Math.sin(a) * r) / radius;
    emit({ x: cx, y: -cy }); // invert so up is positive
  };

  // While idle, mirror the external value (clamped to the unit circle so a
  // W+A diagonal doesn't push the knob outside the well).
  let shown = pos;
  if (activePointer.current === null && value) {
    const mag = Math.hypot(value.x, value.y);
    const s = mag > 1 ? 1 / mag : 1;
    shown = { x: value.x * s, y: value.y * s };
  }

  return (
    <div className={`flex flex-col items-center gap-1 select-none ${disabled ? "opacity-40" : ""}`}>
      {label && <div className="text-xs uppercase text-slate-400">{label}</div>}
      <div
        ref={ref}
        className={`relative rounded-full bg-slate-800 border border-slate-700 touch-none ${
          disabled ? "pointer-events-none" : ""
        }`}
        style={{ width: size, height: size }}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0 || activePointer.current !== null) return;
          activePointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromEvent(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!disabled && activePointer.current === e.pointerId)
            updateFromEvent(e.clientX, e.clientY);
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
            width: knobR * 2,
            height: knobR * 2,
            left: radius + shown.x * (radius - knobR) - knobR,
            top: radius - shown.y * (radius - knobR) - knobR,
            transition: activePointer.current !== null ? "none" : "all 0.15s ease-out",
          }}
        />
      </div>
      <div className="text-[10px] tabular-nums text-slate-500">
        {shown.x.toFixed(2)}, {shown.y.toFixed(2)}
      </div>
    </div>
  );
}
