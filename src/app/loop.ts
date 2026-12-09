import { STEP_MS } from '@sim';

const MAX_FRAME_MS = 100; // longer frames lose the extra real time
const MAX_STEPS = 40; // safety net per frame

/** How many ticks this frame runs (demo lines 1336–1338): `acc` carries the real time not yet stepped. `speed` is the
 * 배속 (1, 2, 4, 8), 0 when paused: the frame time is cut to 0.1 s first, then multiplied. */
export function frameSteps(acc: { ms: number }, dtMs: number, speed = 1): number {
  acc.ms += Math.max(0, Math.min(MAX_FRAME_MS, dtMs)) * speed; // the first frame can be stamped before the loop started
  let n = 0;
  while (acc.ms >= STEP_MS && n < MAX_STEPS) {
    acc.ms -= STEP_MS;
    n++;
  }
  if (n >= MAX_STEPS) acc.ms = 0;
  return n;
}

/** Hidden test aid: `?timescale=2|4` multiplies the 배속, and so does the 느린 배속 `0.25|0.5` on a practice game only
 * (a slowed daily game would get around 실전 having no pause). Exact match only; anything else is 1. Never an input. */
export function timescaleOf(search: string, practice = false): 0.25 | 0.5 | 1 | 2 | 4 {
  const v = new URLSearchParams(search).get('timescale');
  return v === '4' ? 4 : v === '2' ? 2 : practice && v === '0.5' ? 0.5 : practice && v === '0.25' ? 0.25 : 1;
}

/** 느린 배속 stretches what the screen times in real time by the same ratio (실전's 작전 준비 시간 제한, the cover of a 교신
 * to read back): ×4 at 0.25. 2 and 4 leave them as they are. */
export const stretchOf = (timescale: number): number => (timescale < 1 ? 1 / timescale : 1);

/** Fixed-step frame loop. `pace()` is the 배속, 0 while paused: pausing is simply not calling step, checked before every
 * tick. Neither is an input. Returns a stop function. */
export function startLoop(step: () => void, onFrame: (now: number) => void, pace: () => number): () => void {
  let last = performance.now();
  const acc = { ms: 0 };
  let id = 0;
  const frame = (now: number) => {
    for (let n = frameSteps(acc, now - last, pace()); n > 0 && pace() !== 0; n--) step();
    last = now;
    onFrame(now);
    id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(id);
}
