// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

interface Props {
  label?: string;
  detail?: string;
}

/** Indeterminate: download and initialization do not expose a reliable percentage. */
export function Loading({ label = "Preparing viewer…", detail }: Props) {
  return (
    <div
      role="status"
      aria-label={label}
      aria-live="polite"
      aria-atomic="true"
      className="inline-flex max-w-full items-center gap-3 rounded-lg bg-slate-900/90 px-4 py-3 text-left"
    >
      <span
        aria-hidden="true"
        className="h-5 w-5 shrink-0 rounded-full border-2 border-duck-400 border-t-transparent motion-safe:animate-spin"
      />
      <div className="min-w-0">
        <div className="text-sm font-medium text-slate-200">{label}</div>
        {detail && <div className="mt-0.5 text-xs text-slate-400">{detail}</div>}
      </div>
    </div>
  );
}
