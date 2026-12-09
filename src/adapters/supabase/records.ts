// The real 기록 보관소 (#256 §6, §7): submits to POST /api/submit-run, reads boards and 내 기록 from Supabase, and keeps
// what it could not send in this browser. It takes every failure in itself: a game never stops on the server.
import { callsignFault } from '../callsign';
import { headerOf, type RecordArchive, type StoredRun, type Submission, type SubmitReply } from '../index';
import type { browserRuns } from '../mock/records';
import { flag, isMission, isObject, isRankRecord, isRecord, isWhy } from '../runFormat';
import { within } from './account';
import type { Remote } from './remote';

/** POST /api/submit-run with the user's token; a fetch Response is one. */
export type Post = (body: string, token: string, signal: AbortSignal) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

const SUBMIT_MS = 30_000;
const READ_MS = 8000;
const KEEP = 20; // 내 기록 shows the newest 20

const named = (x: unknown): x is string => typeof x === 'string' && callsignFault(x) === null;
const dated = (x: unknown): x is string => typeof x === 'string' && !Number.isNaN(Date.parse(x));
const newestFirst = (a: StoredRun, z: StoredRun) => Date.parse(z.createdAt) - Date.parse(a.createdAt);

/** `this browser's runs` under observer.runs.local; `isReplay` is the sim's 재생 자료 check, a header checked with no inputs. */
export function supabaseArchive(remote: Remote, post: Post, local: ReturnType<typeof browserRuns>, isReplay: (x: unknown) => boolean): RecordArchive {
  /** A row the server sent: the submit reply, or one of 내 기록. */
  const isReply = (x: unknown): x is SubmitReply =>
    isObject(x) &&
    named(x.callsign) &&
    isRecord(x.record) &&
    Array.isArray(x.missions) &&
    x.missions.every(isMission) &&
    isObject(x.replay) &&
    isReplay({ ...x.replay, inputs: [] }) &&
    dated(x.createdAt) &&
    flag(x.ranked) &&
    flag(x.dailyOk) &&
    isWhy(x.unverifiedWhy);
  const sent = (r: SubmitReply): StoredRun => ({
    callsign: r.callsign, record: r.record, missions: r.missions, replay: r.replay, createdAt: r.createdAt,
    ranked: r.ranked, dailyOk: r.dailyOk, unverifiedWhy: r.unverifiedWhy, sent: 'yes',
  });
  /** Each submission's one row in this browser, by its createdAt: 다시 보내기 submits the same Submission again. */
  const rows = new WeakMap<Submission, string>();
  const rowOf = (runs: StoredRun[], s: Submission, header: StoredRun['replay']) =>
    runs.findIndex((r) => r.createdAt === rows.get(s) && JSON.stringify([r.record, r.replay]) === JSON.stringify([s.record, header]));
  return {
    async submit(s) {
      const header = headerOf(s.replay); // 내 기록 keeps the header only
      // No callsign (the placeholder is reserved) or no session means no profile: the server would refuse, so nothing is
      // sent (OQ-9). A token lookup that fails or stalls is a failed send, inside the same 30 s.
      let tried = named(s.callsign);
      if (tried) {
        const reply = await within(SUBMIT_MS, async (signal) => {
          const token = await remote.token();
          if (!token) {
            tried = false;
            return null;
          }
          const answer = await post(JSON.stringify(s), token, signal);
          return answer.ok ? answer.json() : null;
        }).catch(() => null);
        if (isReply(reply)) {
          // A resend: the row of its earlier failure goes. The server has the run, so a row that stays is only a duplicate.
          try {
            const runs = local.load();
            const at = rowOf(runs, s, header);
            if (at >= 0) local.save(runs.toSpliced(at, 1));
          } catch {
            // this browser's storage refused: the run is still saved
          }
          return sent(reply);
        }
      }
      // The server has not seen it: no 일일 판정 and no board. A resend that fails again changes its row, not adds one.
      const runs = local.load();
      const at = rowOf(runs, s, header);
      const run: StoredRun = {
        callsign: s.callsign, record: s.record, missions: s.missions, replay: header, createdAt: runs[at]?.createdAt ?? new Date().toISOString(),
        ranked: false, dailyOk: false, unverifiedWhy: null, sent: tried ? 'failed' : 'no',
      };
      local.save(at >= 0 ? runs.with(at, run) : [...runs, run]);
      rows.set(s, run.createdAt);
      return run;
    },
    async board(mode, scenario, b, day) {
      const rows = await within(READ_MS, () => remote.board(mode, scenario, b, day)).catch(() => []);
      return rows.flatMap((r) =>
        isObject(r) && named(r.callsign) && dated(r.createdAt) && isRankRecord(r.record)
          ? [{ callsign: r.callsign, fake: false, createdAt: r.createdAt, record: r.record }]
          : [],
      );
    },
    async mine() {
      const server: unknown[] = await within(READ_MS, () => remote.runs(KEEP)).catch(() => []);
      return [...server.filter(isReply).map(sent), ...local.load().reverse()].sort(newestFirst).slice(0, KEEP);
    },
  };
}
