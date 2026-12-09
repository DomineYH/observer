import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { memoryRemote } from '../../../tests/acceptance/memoryRemote';
import { memoryStorage } from '../../../tests/acceptance/storage';
import { supabaseAccount } from './account';

const SAVED = 'observer.supabase.callsign';

const setup = () => {
  const fake = memoryRemote();
  const storage = memoryStorage();
  return { fake, storage, account: supabaseAccount(fake.remote, storage) };
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('실제 계정: 첫 호출부호 신청은 익명 로그인을 하고 호출부호를 넣는다', async () => {
  const { fake, account } = setup();
  expect(await account.claim('  참새12 ')).toEqual({ ok: true, callsign: '참새12' });
  expect(fake.calls).toEqual(['signIn', 'setCallsign']);
  expect([...fake.profiles.values()]).toEqual(['참새12']);
  expect(await account.callsign()).toBe('참새12');
  // A second claim uses the same session.
  expect(await account.claim('참새13')).toEqual({ ok: true, callsign: '참새13' });
  expect(fake.calls.filter((c) => c === 'signIn')).toHaveLength(1);
  expect([...fake.profiles.values()]).toEqual(['참새13']);
});

test('실제 계정: 형식·예약어는 서버에 묻지 않고 거절한다', async () => {
  const { fake, account } = setup();
  expect(await account.claim('a')).toEqual({ ok: false, reason: 'format' });
  expect(await account.claim('갈매기')).toEqual({ ok: false, reason: 'reserved' });
  expect(await account.claim('ADMIN')).toEqual({ ok: false, reason: 'reserved' });
  expect(fake.calls).toEqual([]);
});

test('실제 계정: 남이 쓰는 호출부호는 taken, DB의 check 거절은 format', async () => {
  const { fake, account } = setup();
  fake.profiles.set('someone', 'Kim');
  expect(await account.claim('kim')).toEqual({ ok: false, reason: 'taken' });
  fake.refused.add('참새12');
  expect(await account.claim('참새12')).toEqual({ ok: false, reason: 'format' });
});

test('실제 계정: 서버에 닿지 못하면 unavailable, 지금 호출부호는 그대로', async () => {
  const { fake, account } = setup();
  await account.claim('참새12');
  fake.failing.add('setCallsign');
  expect(await account.claim('참새13')).toEqual({ ok: false, reason: 'unavailable' });
  expect(await account.callsign()).toBe('참새12');
  fake.failing.add('callsign');
  expect(await account.callsign()).toBe('참새12'); // the last value the server confirmed
  // A sign-in that fails is unavailable too, and makes no profile.
  const first = setup();
  first.fake.failing.add('signIn');
  expect(await first.account.claim('참새12')).toEqual({ ok: false, reason: 'unavailable' });
  expect(first.fake.profiles.size).toBe(0);
});

test('실제 계정: 호출부호 신청은 8초까지 기다린다', async () => {
  for (const [ms, want] of [
    [7999, { ok: true, callsign: '참새12' }],
    [8000, { ok: false, reason: 'unavailable' }],
  ] as const) {
    const { fake, account } = setup();
    fake.delayMs.setCallsign = ms;
    const claim = account.claim('참새12');
    await vi.advanceTimersByTimeAsync(8000);
    expect(await claim, String(ms)).toEqual(want);
  }
});

test('실제 계정: 8초가 지나 unavailable이 된 신청은 호출부호를 바꾸지 않는다', async () => {
  for (const late of ['signIn', 'setCallsign'] as const) {
    const { fake, account } = setup();
    fake.delayMs[late] = 8001;
    const claim = account.claim('참새12');
    await vi.advanceTimersByTimeAsync(8000);
    expect(await claim, late).toEqual({ ok: false, reason: 'unavailable' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fake.profiles.size, late).toBe(0);
    expect(await account.callsign(), late).toBeNull();
  }
});

/** The account over a Remote whose profile write lands at 7.9 s but whose reply never comes back. */
function lostReply(commits: boolean) {
  const s = setup();
  const remote = {
    ...s.fake.remote,
    async setCallsign(userId: string, callsign: string) {
      await new Promise((r) => setTimeout(r, 7900));
      if (commits) s.fake.profiles.set(userId, callsign);
      return new Promise<never>(() => {});
    },
  };
  return { ...s, account: supabaseAccount(remote, s.storage) };
}

test('실제 계정: 8초에 답을 잃은 쓰기는 프로필을 다시 읽어 판단한다', async () => {
  for (const [commits, want, now] of [
    [true, { ok: true, callsign: '참새12' }, '참새12'],
    [false, { ok: false, reason: 'unavailable' }, '참새11'],
  ] as const) {
    const { fake, account } = lostReply(commits);
    fake.session = 'user-1';
    fake.profiles.set('user-1', '참새11');
    expect(await account.callsign()).toBe('참새11');
    const claim = account.claim('참새12');
    await vi.advanceTimersByTimeAsync(8000);
    expect(await claim, String(commits)).toEqual(want);
    fake.failing.add('callsign'); // the page's own value, not the server's, from here on
    expect(await account.callsign(), String(commits)).toBe(now);
  }
});

test('실제 계정: 답을 잃은 쓰기의 확인 읽기는 2초까지, 그동안 정하기는 답을 기다린다', async () => {
  for (const [ms, want] of [
    [1999, { ok: true, callsign: '참새12' }],
    [2000, { ok: false, reason: 'unavailable' }],
  ] as const) {
    const { fake, account } = lostReply(true);
    fake.session = 'user-1';
    fake.delayMs.callsign = ms;
    let answered = false;
    const claim = account.claim('참새12').finally(() => (answered = true));
    await vi.advanceTimersByTimeAsync(8000 + ms - 1);
    expect(answered, String(ms)).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await claim, String(ms)).toEqual(want);
  }
});

test('실제 계정: 세션 찾기가 8초를 넘기면 익명 로그인을 시작하지 않는다', async () => {
  const { fake, account } = setup();
  fake.delayMs.userId = 8001;
  const claim = account.claim('참새12');
  await vi.advanceTimersByTimeAsync(8000);
  expect(await claim).toEqual({ ok: false, reason: 'unavailable' });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fake.calls).toEqual([]);
});

test('실제 계정: 세션이 없으면 묻지 않고 null', async () => {
  const { fake, storage, account } = setup();
  storage.setItem(SAVED, JSON.stringify('참새12')); // a value from an earlier session does not count without one
  expect(await account.callsign()).toBeNull();
  expect(fake.calls).toEqual([]);
});

test('실제 계정: 행이 없으면 null', async () => {
  const { fake, account } = setup();
  fake.session = 'user-1';
  expect(await account.callsign()).toBeNull();
  expect(fake.calls).toEqual(['callsign']);
});

test('실제 계정: 호출부호 읽기는 2초까지, 넘으면 이 브라우저의 마지막 확인 값', async () => {
  for (const [ms, want] of [
    [1999, '참매1'],
    [2000, '참새12'],
  ] as const) {
    const { fake, storage, account } = setup();
    fake.session = 'user-1';
    fake.profiles.set('user-1', '참매1');
    storage.setItem(SAVED, JSON.stringify('참새12'));
    fake.delayMs.callsign = ms;
    const read = account.callsign();
    await vi.advanceTimersByTimeAsync(2000);
    expect(await read, String(ms)).toBe(want);
  }
});

test('실제 계정: 서버가 확인한 호출부호를 저장하고, 실패하면 그것을 준다', async () => {
  const { fake, storage, account } = setup();
  fake.session = 'user-1';
  fake.profiles.set('user-1', '참매1');
  expect(await account.callsign()).toBe('참매1');
  fake.failing.add('callsign');
  expect(await account.callsign()).toBe('참매1');
  // An edited saved value that breaks the rules is none.
  storage.setItem(SAVED, JSON.stringify('관측'));
  expect(await account.callsign()).toBeNull();
  storage.setItem(SAVED, '{');
  expect(await account.callsign()).toBeNull();
});

test('실제 계정: 서버에서 온 틀린 호출부호는 없는 것으로 본다', async () => {
  for (const bad of ['<b>x</b>', '관측', 'a', 42, { callsign: '참새12' }]) {
    const { fake, storage, account } = setup();
    fake.session = 'user-1';
    fake.profiles.set('user-1', bad);
    expect(await account.callsign(), String(bad)).toBeNull();
    expect(storage.getItem(SAVED), String(bad)).toBeNull();
  }
});
