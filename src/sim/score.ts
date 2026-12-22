// 점수 (#284): the one place the score changes, so the 점수 내역 always sums to it. The log is not hashed (stateHash.ts).
import type { ScoreReason, SimState } from './types';

export function addScore(s: SimState, reason: ScoreReason, delta: number, count?: number): void {
  if (delta === 0) return;
  s.score += delta;
  // a new array on each change: the UI tells a change by identity
  s.scoreLog = [...s.scoreLog, { tick: s.tick, reason, delta, ...(count === undefined ? {} : { count }) }];
}
