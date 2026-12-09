// The ten goldens' [unverifiedWhy, dailyOk] when submitted at 2026-11-11 12:00 KST (OQ-1), for submitRun and its bundle:
// the three ended games are verified, the seven stopped at 임무끝 are replay; only golden 4 is that day's game.
import type { UnverifiedWhy } from '@adapters/index';

export const GOLDEN_VERDICTS: Record<string, [UnverifiedWhy | null, boolean]> = {
  '0-empty.json': ['replay', false],
  '1-grid-eom.json': ['replay', false],
  '2-polar-move.json': ['replay', false],
  '3-time-limit.json': [null, false],
  '4-desktop-play.json': [null, true],
  '5-real-laser-move.json': ['replay', false],
  '6-real-play.json': [null, false], // its roundsPerUnit 18.3 is no format error (OQ-2)
  '7-apc-grid-eom.json': ['replay', false],
  '8-combat.json': ['replay', false],
  'guns-k9.json': ['replay', false],
};
