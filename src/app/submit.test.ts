import { describe, expect, test, vi } from 'vitest';
import type { StoredRun, Submission } from '@adapters/index';
import { submitEnded, type Ended } from './submit';
import { readGolden } from '../../tests/golden/golden';

const g = readGolden('3-time-limit.json');
const submission: Submission = { callsign: '매', record: g.record, missions: [], replay: g.replay };
const stored = { callsign: '매', createdAt: '2026-11-11T03:00:00.000Z', sent: 'yes' } as StoredRun;

function run(isTutorial: boolean, submit: (s: Submission) => Promise<StoredRun>) {
  const results: Ended[] = [];
  const make = vi.fn(() => submission);
  const archive = { submit: vi.fn(submit) };
  submitEnded(isTutorial, make, archive, (r) => results.push(r));
  return { results, make, archive };
}

describe('submitEnded: what an ended game does with 기록 보관소', () => {
  test('a tutorial game is never submitted, nor even made into a submission', async () => {
    const { results, make, archive } = run(true, async () => stored);
    await Promise.resolve();
    expect(results).toEqual([{ saved: 'tutorial' }]);
    expect(make).not.toHaveBeenCalled();
    expect(archive.submit).not.toHaveBeenCalled();
  });

  test('a game is submitted once: pending, then the kept run', async () => {
    const { results, archive } = run(false, async () => stored);
    expect(results).toEqual([{ replay: g.replay, saved: 'pending' }]);
    await vi.waitFor(() => expect(results).toHaveLength(2));
    expect(results[1]).toEqual({ replay: g.replay, saved: stored });
    expect(archive.submit).toHaveBeenCalledExactlyOnceWith(submission);
  });

  test('an archive that refuses gives failed', async () => {
    const { results } = run(false, async () => Promise.reject(new Error('offline')));
    await vi.waitFor(() => expect(results).toHaveLength(2));
    expect(results[1]).toEqual({ replay: g.replay, saved: 'failed' });
  });
});
