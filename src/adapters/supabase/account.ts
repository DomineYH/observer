// The real 계정 (#251): an anonymous Supabase user made at the first claim, and its callsign in profiles.
import { callsignFault, cleanCallsign } from '../callsign';
import type { Account } from '../index';
import type { Remote } from './remote';

const KEY = 'observer.supabase.callsign'; // the last callsign the server confirmed in this browser
const READ_MS = 2000;
const CLAIM_MS = 8000;

/** `run`'s answer if it comes in under `ms`; at `ms` its signal aborts and the wait fails. The limit starts first, so an
 * answer at exactly `ms` is late. */
export function within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const abort = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const limit = setTimeout(() => {
      abort.abort();
      reject(new Error(`${ms} ms 초과`));
    }, ms);
    run(abort.signal).then(
      (v) => (clearTimeout(limit), resolve(v)),
      (e: unknown) => (clearTimeout(limit), reject(e)),
    );
  });
}

const valid = (c: unknown): c is string => typeof c === 'string' && callsignFault(c) === null;

export function supabaseAccount(remote: Remote, storage: Pick<Storage, 'getItem' | 'setItem'>): Account {
  const saved = (): string | null => {
    try {
      const v: unknown = JSON.parse(storage.getItem(KEY) ?? 'null');
      return valid(v) ? v : null; // edited storage is not trusted
    } catch {
      return null;
    }
  };
  const save = (c: string) => {
    try {
      storage.setItem(KEY, JSON.stringify(c));
    } catch {
      // only a fallback for a slow read: the server keeps the callsign
    }
  };
  return {
    async callsign() {
      try {
        // The limit covers the session's start and refresh too: the game does not start before this answers (#251 §6).
        const c = await within(READ_MS, async () => {
          const user = await remote.userId();
          return user ? remote.callsign(user) : null;
        });
        if (!valid(c)) return null;
        save(c);
        return c;
      } catch {
        return saved();
      }
    },
    async claim(input) {
      const callsign = cleanCallsign(input);
      const fault = callsignFault(callsign);
      if (fault) return { ok: false, reason: fault };
      let answer: Awaited<ReturnType<Remote['setCallsign']>>;
      let sent = undefined as { user: string; signal: AbortSignal } | undefined; // the write, once it has gone out
      try {
        // The sign-in is the claim's (#251 §1): no user is made before someone names themselves.
        answer = await within(CLAIM_MS, async (signal) => {
          // Each step starts only while the claim is unanswered: after unavailable no user is made and the callsign stays (#251 §7).
          let user = await remote.userId();
          signal.throwIfAborted();
          user ??= await remote.signIn();
          signal.throwIfAborted();
          sent = { user, signal };
          return remote.setCallsign(user, callsign, signal);
        });
      } catch {
        // The limit passed with the write out: it may have landed without its reply, so the profile says which.
        // ponytail: a failed or late read here answers unavailable though the write may have landed; this page keeps the old
        // name until the next startup's callsign() reads the profile. Re-read on the page if players see a stale name.
        const write = sent;
        const landed = write?.signal.aborted && (await within(READ_MS, () => remote.callsign(write.user)).catch(() => null)) === callsign;
        if (!landed) return { ok: false, reason: 'unavailable' };
        answer = 'ok';
      }
      if (answer === 'taken') return { ok: false, reason: 'taken' };
      if (answer === 'refused') return { ok: false, reason: 'format' }; // the browser's rules and the table's disagree
      save(callsign);
      return { ok: true, callsign };
    },
  };
}
