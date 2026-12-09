// 계정 mock (demo lines 1455–1466, PRD 10.1): the callsign lives in this browser's storage.
import { callsignFault, cleanCallsign } from '../callsign';
import type { Account } from '../index';
import { FAKE_RUNS } from './records';

const KEY = 'observer.callsign';
// 중복: the mock board's names are taken.
const reason = (c: string) => callsignFault(c) ?? (FAKE_RUNS.some((r) => r.callsign === c) ? 'taken' : null);

export function mockAccount(storage: Pick<Storage, 'getItem' | 'setItem'>): Account {
  const saved = (): string | null => {
    try {
      const v: unknown = JSON.parse(storage.getItem(KEY) ?? 'null');
      return typeof v === 'string' && reason(v) === null ? v : null; // edited storage is not trusted
    } catch {
      return null;
    }
  };
  return {
    callsign: async () => saved(),
    async claim(input) {
      const callsign = cleanCallsign(input);
      const why = reason(callsign);
      if (why) return { ok: false, reason: why };
      storage.setItem(KEY, JSON.stringify(callsign));
      return { ok: true, callsign };
    },
  };
}
