// The real Remote over a stubbed supabase-js client, under the real 계정 and 기록 보관소: what the SDK's own answers
// (a session that cannot refresh, a stalled initialisation) become for the player.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { validateReplay, type GameRecord } from '@sim';
import type { Submission } from '../index';
import { replayData } from '../../../tests/acceptance/init';
import { memoryStorage } from '../../../tests/acceptance/storage';
import { browserRuns } from '../mock/records';
import { supabaseAccount } from './account';
import { supabaseArchive, type Post } from './records';
import { supabaseRemote } from './remote';

/** What the stubbed client answers; each test sets what it needs. */
const sdk = vi.hoisted(() => ({
  getSession: (): Promise<unknown> => Promise.resolve({ data: { session: null }, error: null }),
  profile: (): Promise<unknown> => Promise.resolve({ data: null, error: null }),
  signIn: (): Promise<unknown> => Promise.resolve({ data: { user: { id: 'user-1' } }, error: null }),
  /** The profile writes asked, and the abort signal each was given. */
  upserts: [] as { row: unknown; signal?: AbortSignal }[],
}));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getSession: () => sdk.getSession(), signInAnonymously: () => sdk.signIn() },
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: () => sdk.profile(),
        upsert(row: unknown) {
          const asked: (typeof sdk.upserts)[number] = { row };
          sdk.upserts.push(asked);
          // A write that answers only when it is aborted, as fetch does.
          return {
            abortSignal: (signal: AbortSignal) => (
              (asked.signal = signal),
              new Promise((r) => signal.addEventListener('abort', () => r({ error: { code: '20', message: 'AbortError' } })))
            ),
          };
        },
      };
      return query;
    },
  }),
}));

const SAVED = 'observer.supabase.callsign';
const SESSION = { user: { id: 'user-1' }, access_token: 'token-1' };
const isReplay = (x: unknown) => validateReplay(x).ok;
const RECORD: GameRecord = {
  ticks: 30000, seed: 20261106, seedKind: 'daily', cleared: true, clearTick: 20000, roundsTotal: 30, missions: 3,
  adjustRounds: 4, firstErrorAvg: 20, directionErrorAvg: 5, reportAccuracyPct: 100, roundsPerUnit: 7.5, neutralized: 4,
  combatUnits: 4, earlyDefeats: 1, friendlyHits: 0, friendlyLosses: 0, dangerCloseMissed: 0, observerLost: false,
  postMoves: 0, compromised: false, score: 2000, mode: 'standard',
};
const RUN: Submission = { callsign: '참새12', record: RECORD, missions: [], replay: replayData([{ t: 0, a: 'start', v: [320, 320] }]) };
const after = <T>(ms: number, value: T) => new Promise<T>((r) => setTimeout(() => r(value), ms));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function archive() {
  const posted: string[] = [];
  const post: Post = async (_body, token) => (posted.push(token), { ok: false, json: async () => null });
  const storage = memoryStorage();
  return { posted, archive: supabaseArchive(supabaseRemote('https://project.invalid', 'key'), post, browserRuns(storage, 'observer.runs.local', isReplay), isReplay) };
}

test('세션을 새로 고치지 못하면 (SDK가 session null과 error) 보내기 실패: 다시 보낼 수 있다', async () => {
  sdk.getSession = async () => ({ data: { session: null }, error: new Error('refresh: fetch failed') });
  const { posted, archive: a } = archive();
  expect((await a.submit(RUN)).sent).toBe('failed');
  expect(posted).toEqual([]);
});

test('세션이 정말 없으면 (error 없이 session null) 보내지 않고 sent no', async () => {
  sdk.getSession = async () => ({ data: { session: null }, error: null });
  const { posted, archive: a } = archive();
  expect((await a.submit(RUN)).sent).toBe('no');
  expect(posted).toEqual([]);
});

test('시작의 호출부호 읽기는 세션 초기화·새로 고침까지 2초, 넘으면 이 브라우저의 마지막 확인 값', async () => {
  for (const [ms, want] of [
    [1999, '참매1'],
    [2000, '참새12'],
  ] as const) {
    sdk.getSession = () => after(ms, { data: { session: SESSION }, error: null });
    sdk.profile = async () => ({ data: { callsign: '참매1' }, error: null });
    const storage = memoryStorage();
    storage.setItem(SAVED, JSON.stringify('참새12'));
    const read = supabaseAccount(supabaseRemote('https://project.invalid', 'key'), storage).callsign();
    await vi.advanceTimersByTimeAsync(2000);
    expect(await read, String(ms)).toBe(want);
  }
});

test('세션 초기화가 멈추면 2초 뒤 시작한다: 확인 값이 없으면 null', async () => {
  sdk.getSession = () => new Promise(() => {});
  const read = supabaseAccount(supabaseRemote('https://project.invalid', 'key'), memoryStorage()).callsign();
  await vi.advanceTimersByTimeAsync(2000);
  expect(await read).toBeNull();
});

test('8초가 지나면 호출부호 쓰기는 시작하지 않고, 이미 간 쓰기는 끊는다', async () => {
  sdk.getSession = async () => ({ data: { session: null }, error: null });
  sdk.signIn = () => after(8001, { data: { user: { id: 'user-1' } }, error: null });
  sdk.upserts = [];
  const late = supabaseAccount(supabaseRemote('https://project.invalid', 'key'), memoryStorage()).claim('참새12');
  await vi.advanceTimersByTimeAsync(8000);
  expect(await late).toEqual({ ok: false, reason: 'unavailable' });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(sdk.upserts).toEqual([]);

  sdk.getSession = async () => ({ data: { session: SESSION }, error: null });
  const stalled = supabaseAccount(supabaseRemote('https://project.invalid', 'key'), memoryStorage()).claim('참새12');
  await vi.advanceTimersByTimeAsync(7999);
  expect(sdk.upserts.map((u) => [u.row, u.signal?.aborted])).toEqual([[{ id: 'user-1', callsign: '참새12' }, false]]);
  await vi.advanceTimersByTimeAsync(1);
  expect(await stalled).toEqual({ ok: false, reason: 'unavailable' });
  expect(sdk.upserts[0]!.signal?.aborted).toBe(true);
});
