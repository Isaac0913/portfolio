/**
 * Resolution governor. Watches the average frame time and moves the render
 * scale in small steps, with a dead band between "too slow" and "room to spare"
 * and a growing wait before retrying a scale that already proved too slow.
 */
export interface Governor {
  readonly scale: number;
  /** Feed one frame. Returns true when the scale changed. */
  tick(dtMs: number): boolean;
  /** Ignore the next frames, for example after a resize or a tab switch. */
  settle(): void;
}

const SLOW_MS = 21.5;
const FAST_MS = 17.6;
const WINDOW = 40;

export function createGovernor(start: number, min: number, max: number): Governor {
  let scale = start;
  let sum = 0;
  let count = 0;
  let skip = 60;
  let goodWindows = 0;
  let retryAfter = 4;
  let raised = false;

  const reset = (frames: number): void => {
    sum = 0;
    count = 0;
    skip = frames;
  };

  return {
    get scale() {
      return scale;
    },
    settle() {
      reset(20);
    },
    tick(dtMs) {
      if (skip > 0) {
        skip--;
        return false;
      }
      // A single long hitch is loading or another tab, not render cost.
      sum += Math.min(dtMs, 70);
      if (++count < WINDOW) return false;
      const avg = sum / count;
      sum = 0;
      count = 0;
      if (avg > SLOW_MS) {
        goodWindows = 0;
        if (raised) retryAfter = Math.min(64, retryAfter * 2);
        raised = false;
        if (scale <= min) return false;
        scale = Math.max(min, scale * Math.max(0.72, Math.min(0.92, Math.sqrt(18 / avg))));
        reset(12);
        return true;
      }
      if (avg < FAST_MS && scale < max) {
        if (++goodWindows < retryAfter) return false;
        goodWindows = 0;
        raised = true;
        scale = Math.min(max, scale * 1.12);
        reset(12);
        return true;
      }
      return false;
    },
  };
}
