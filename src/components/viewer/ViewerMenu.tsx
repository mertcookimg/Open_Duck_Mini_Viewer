// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useDropdownBoundary } from "../../hooks/useDropdown";

type Menu = "Axes" | "Inspect";

const canShare = (scene: HTMLElement) => scene.clientWidth > 460 && scene.clientHeight > 460;

export function ViewerMenus({ axes, inspect }: { axes: ReactNode; inspect: ReactNode }) {
  const [open, setOpen] = useState<Menu[]>([]);
  const active = useRef<Menu>("Axes");
  const axesRef = useRef<HTMLButtonElement>(null);
  const inspectRef = useRef<HTMLButtonElement>(null);
  const dismiss = useCallback((restoreFocus: boolean) => {
    setOpen([]);
    if (restoreFocus) {
      const trigger = active.current === "Axes" ? axesRef : inspectRef;
      trigger.current?.focus({ preventScroll: true });
    }
  }, []);
  const rootRef = useDropdownBoundary(open.length > 0, dismiss);

  // The scene can shrink independently of the window when a sidebar grows.
  useEffect(() => {
    if (open.length < 2) return;
    const root = rootRef.current!;
    const observer = new ResizeObserver(() => {
      if (!canShare(root)) setOpen([active.current]);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [open.length, rootRef]);

  function toggle(name: Menu) {
    active.current = name;
    if (open.includes(name)) setOpen(open.filter((item) => item !== name));
    else setOpen(canShare(rootRef.current!) ? [...open, name] : [name]);
  }

  function menu(name: Menu, children: ReactNode) {
    const expanded = open.includes(name);
    const position = name === "Axes" ? "left-2 items-start" : "right-2 items-end";
    return (
      <div
        onFocusCapture={() => {
          active.current = name;
        }}
        className={`viewer-menu pointer-events-none absolute top-2 bottom-2 z-20 flex flex-col gap-1 ${position}`}
      >
        <button
          ref={name === "Axes" ? axesRef : inspectRef}
          type="button"
          aria-expanded={expanded}
          onClick={() => toggle(name)}
          className="pointer-events-auto shrink-0 flex items-center gap-1 rounded-lg bg-slate-900/90 px-2 h-9 font-semibold text-xs text-slate-200 backdrop-blur hover:bg-slate-800"
        >
          <span className="w-3" aria-hidden="true">
            {expanded ? "▾" : "▸"}
          </span>
          {name}
        </button>
        {expanded && (
          <div className="viewer-menu-content pointer-events-auto min-h-0 overflow-y-auto overscroll-contain bg-slate-900/95 rounded-lg p-2 text-xs text-slate-200 shadow-xl backdrop-blur">
            {children}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="absolute inset-0 pointer-events-none" ref={rootRef}>
      {menu("Axes", axes)}
      {menu("Inspect", inspect)}
    </div>
  );
}
