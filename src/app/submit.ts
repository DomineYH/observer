// The assembly point's 기록 보관소 step for an ended game, apart from main.tsx so its one guard can be tested.
import type { ReplayData } from '@sim';
import type { RecordArchive, StoredRun, Submission } from '@adapters/index';
import type { DebriefSaved } from '@ui/Debrief';

/** What 사후강평 shows of an ended game's submission. */
export type Ended = { replay?: ReplayData; saved: DebriefSaved };

/** What a game that just ended does with 기록 보관소. A tutorial game never reaches it: this is the only guard (#253 §6). */
export function submitEnded(isTutorial: boolean, make: () => Submission, archive: Pick<RecordArchive, 'submit'>, set: (r: Ended) => void): void {
  if (isTutorial) return set({ saved: 'tutorial' });
  send(make(), archive, set);
}

/** One submit of a submission: pending, then the kept run or 'failed'. 다시 보내기 calls it again with the same one. */
export function send(submission: Submission, archive: Pick<RecordArchive, 'submit'>, set: (r: Ended) => void): void {
  const done = (saved: StoredRun | 'failed') => set({ replay: submission.replay, saved });
  set({ replay: submission.replay, saved: 'pending' });
  archive.submit(submission).then(done, () => done('failed'));
}
