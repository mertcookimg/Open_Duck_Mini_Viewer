// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

/** Leave modified shortcuts and input editing to the browser. Always process
 * keyup separately so a focus change cannot leave a movement key held. */
export function canUseShortcut(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing)
    return false;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return true;
  return !target.isContentEditable && !target.matches("input, textarea, select");
}
