// What the real 계정·기록 보관소 need from Supabase (#256 §2), and its supabase-js implementation: the only file that
// imports the package. Rows come back renamed to the browser's keys and unchecked; the adapters check them.
import { createClient } from '@supabase/supabase-js';
import type { Board, RankedMode } from '../index';

export interface Remote {
  /** The local session's user; may wait for the session's start or refresh. Throws when the session could not be read. */
  userId(): Promise<string | null>;
  /** Anonymous sign-in: the new user's id. Throws when it cannot. */
  signIn(): Promise<string>;
  /** The session's access token, for POST /api/submit-run; null only when there is no session. Throws like userId. */
  token(): Promise<string | null>;
  /** The user's own profiles.callsign; null when there is no row. Throws on failure. */
  callsign(userId: string): Promise<unknown>;
  /** Insert or change the user's callsign: taken when another has it, refused by the table's check. Throws otherwise, and
   * when `signal` aborts the write. */
  setCallsign(userId: string, callsign: string, signal: AbortSignal): Promise<'ok' | 'taken' | 'refused'>;
  /** board_rows, each as a RankRow without `fake`. */
  board(mode: RankedMode, scenario: string, b: Board, day?: number): Promise<unknown[]>;
  /** The user's own runs, newest first, each as a SubmitReply (the 재생 자료 header, not the 입력 기록). */
  runs(limit: number): Promise<unknown[]>;
}

const UNIQUE = '23505';
const CHECK = '23514';

export function supabaseRemote(url: string, key: string): Remote {
  const client = createClient(url, key);
  const session = async () => {
    const { data, error } = await client.auth.getSession(); // a failed refresh is session null with an error
    if (error) throw error;
    return data.session;
  };
  return {
    userId: async () => (await session())?.user.id ?? null,
    async signIn() {
      const { data, error } = await client.auth.signInAnonymously();
      if (error || !data.user) throw error ?? new Error('익명 로그인에 사용자가 없다');
      return data.user.id;
    },
    token: async () => (await session())?.access_token ?? null,
    async callsign(userId) {
      const { data, error } = await client.from('profiles').select('callsign').eq('id', userId).maybeSingle();
      if (error) throw error;
      return data?.callsign ?? null;
    },
    async setCallsign(userId, callsign, signal) {
      const { error } = await client.from('profiles').upsert({ id: userId, callsign }).abortSignal(signal);
      if (!error) return 'ok';
      if (error.code === UNIQUE) return 'taken';
      if (error.code === CHECK) return 'refused';
      throw error;
    },
    async board(mode, scenario, b, day) {
      const { data, error } = await client.rpc('board_rows', { p_mode: mode, p_scenario: scenario, p_board: b, p_day: day ?? null });
      if (error) throw error;
      return (data as Record<string, unknown>[]).map((r) => ({
        callsign: r.callsign,
        createdAt: r.created_at,
        record: {
          score: r.score, cleared: r.cleared, clearTick: r.clear_tick, roundsTotal: r.rounds_total,
          firstErrorAvg: r.first_error_avg, reportAccuracyPct: r.report_accuracy_pct, missions: r.missions,
        },
      }));
    },
    async runs(limit) {
      // RLS gives the user their own rows only; the callsign is the profile's now, as on the boards (#251 §3).
      const { data, error } = await client
        .from('runs')
        .select('record, missions, header, created_at, ranked, daily_ok, unverified_why, profiles(callsign)')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data as Record<string, unknown>[]).map((r) => ({
        callsign: (r.profiles as { callsign?: unknown } | null)?.callsign,
        record: r.record,
        missions: r.missions,
        replay: r.header,
        createdAt: r.created_at,
        ranked: r.ranked,
        dailyOk: r.daily_ok,
        unverifiedWhy: r.unverified_why,
      }));
    },
  };
}
