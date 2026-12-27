// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useRef, type KeyboardEvent, type PointerEvent } from "react";

interface Props {
  label: string;
  size: number;
  min: number;
  max: number;
  trailing?: boolean;
  onSize: (value: number) => void;
  orientation: "vertical" | "horizontal";
}

/** Pointer capture keeps the resize local, even if the handle disappears
 * during a drag. Use CSS pixels for mouse, touch and pen alike. */
export function Resizer({ onSize, orientation, label, size, min, max, trailing }: Props) {
  const horizontal = orientation === "horizontal";
  const direction = trailing ? -1 : 1;
  const drag = useRef<{ id: number; position: number; size: number } | null>(null);
  const resize = (requested: number) => {
    const next = Math.max(min, Math.min(max, Math.round(requested)));
    if (next !== size) onSize(next);
  };
  const coordinate = (event: PointerEvent) => (horizontal ? event.clientY : event.clientX);

  const onKeyDown = (event: KeyboardEvent) => {
    const forward = horizontal ? "ArrowDown" : "ArrowRight";
    const backward = horizontal ? "ArrowUp" : "ArrowLeft";
    const step = (event.shiftKey ? 40 : 10) * direction;
    if (event.key === "Home") resize(min);
    else if (event.key === "End") resize(max);
    else if (event.key === forward) resize(size + step);
    else if (event.key === backward) resize(size - step);
    else return;
    event.preventDefault();
  };

  const begin = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, position: coordinate(event), size };
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    const delta = coordinate(event) - drag.current.position;
    resize(drag.current.size + direction * delta);
  };

  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  };

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={size}
      aria-valuetext={`${size} pixels`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      className={
        (horizontal
          ? "h-1 cursor-row-resize after:-inset-y-2"
          : "w-1 cursor-col-resize after:-inset-x-2") +
        " relative after:absolute after:inset-0 touch-none select-none shrink-0 focus-visible:bg-duck-400 bg-slate-800 hover:bg-duck-500/50 active:bg-duck-500/70 rounded transition-colors"
      }
    />
  );
}
