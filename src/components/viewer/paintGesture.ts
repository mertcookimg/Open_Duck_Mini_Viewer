// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

type PointerPosition = Pick<PointerEvent, "pointerId" | "clientX" | "clientY">;
type PointerStart = PointerPosition & Pick<PointerEvent, "button" | "isPrimary">;

/** A paint tap must remain a single-pointer gesture from press to release. */
export class PaintTapTracker {
  private pointers = new Set<number>();
  private candidate: { id: number; x: number; y: number; startedAt: number } | null = null;

  get isTapCandidate(): boolean {
    return this.candidate !== null;
  }

  begin(event: PointerStart, enabled: boolean, now: number): void {
    this.pointers.add(event.pointerId);
    this.candidate =
      enabled && this.pointers.size === 1 && event.isPrimary && event.button === 0
        ? { id: event.pointerId, x: event.clientX, y: event.clientY, startedAt: now }
        : null;
  }

  move(event: PointerPosition): void {
    const tap = this.candidate;
    // Once a gesture becomes a drag, returning to its starting point must
    // not turn it back into a paint tap.
    if (tap?.id === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 8)
      this.candidate = null;
  }

  finish(event: PointerPosition, now: number): boolean {
    const tap = this.candidate;
    const singlePointer = this.pointers.size === 1 && this.pointers.has(event.pointerId);
    this.cancel(event.pointerId);
    // Allow ordinary hand tremor and slower taps while rejecting camera
    // gestures, mismatched releases, and a hold that outlasts 600 ms.
    return (
      singlePointer &&
      tap?.id === event.pointerId &&
      now - tap.startedAt <= 600 &&
      Math.hypot(event.clientX - tap.x, event.clientY - tap.y) <= 8
    );
  }

  cancel(pointerId: number): void {
    this.pointers.delete(pointerId);
    this.candidate = null;
  }
}
