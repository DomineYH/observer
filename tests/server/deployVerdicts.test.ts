// npm run deploy:check's pass/fail rules (#258 §5, #260 §2), on made-up responses: no network, no keys.
import { describe, expect, test } from 'vitest';
import {
  boardOpen,
  functionUp,
  headersFor,
  locked,
  maybePaused,
  noSecret,
  opened,
  refused,
  runsClosed,
  type Seen,
} from '../deploy/verdicts';

const seen = (status: number, body = '', location?: string): Seen => ({ status, body, location });
const LOGIN_PAGE = '<!doctype html><title>Authentication Required</title>';
const DENIED = '{"code":"42501","message":"permission denied for table runs"}';

describe('판정: 배포 보호', () => {
  test.each([
    ['Vercel 로그인 화면(401)', seen(401, LOGIN_PAGE)],
    ['Vercel 로그인으로 보냄', seen(307, '', 'https://vercel.com/sso-api?url=https%3A%2F%2Fobserver.vercel.app')],
    ['Vercel 로그인으로 보냄(하위 도메인)', seen(302, '', 'https://sso.vercel.com/login')],
    ['Vercel 로그인으로 보냄(300)', seen(300, '', 'https://vercel.com/login')],
    ['Vercel 로그인으로 보냄(399)', seen(399, '', 'https://vercel.com/login')],
  ])('토큰 없이 %s → 잠김', (_, s) => expect(locked(s)).toEqual({ ok: true }));

  test.each([
    ['열림(200)', seen(200, '<!doctype html>')],
    ['같은 배포 안으로 보냄', seen(308, '', 'https://observer.vercel.app/')],
    ['닮은 주소로 보냄', seen(307, '', 'https://vercel.com.evil.example/login')],
    ['주소 없이 보냄', seen(307)],
    ['400에 Vercel 주소', seen(400, '', 'https://vercel.com/login')],
    ['299에 Vercel 주소', seen(299, '', 'https://vercel.com/login')],
  ])('토큰 없이 %s → 잠기지 않음', (_, s) => expect(locked(s)).toMatchObject({ ok: false }));

  test('토큰과 함께 200 → 열림, 그 밖은 실패', () => {
    expect(opened(seen(200, '<!doctype html>'))).toEqual({ ok: true });
    for (const status of [401, 307, 404, 500]) expect(opened(seen(status))).toMatchObject({ ok: false });
  });
});

describe('판정: /api/submit-run', () => {
  test('사용자 토큰 없는 POST에 함수의 빈 401 → 함수가 떴고 서버 변수가 있다', () =>
    expect(functionUp(seen(401))).toEqual({ ok: true }));
  test.each([
    [503, '', '서버 변수 없음'],
    [404, '', '함수가 실리지 않음'],
    [401, LOGIN_PAGE, '우회 토큰'],
    [500, '', '500'],
    [200, '', '200'],
  ])('%i → 실패, 이유에 "%s"', (status, body, why) => {
    const v = functionUp(seen(status, body));
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.why).toContain(why);
  });
});

describe('판정: 정적 묶음에 비밀 키가 없다', () => {
  test('키 글자가 뒤따르지 않는 접두사(supabase-js 자체의 글자)는 통과', () =>
    expect(noSecret([{ name: 'assets/index-a1.js', text: 'k.startsWith("sb_secret_")&&x; /* `sb_secret_…` */' }])).toEqual({ ok: true }));
  test('접두사 뒤에 키 글자가 있으면 실패하고 그 파일 이름을 댄다', () => {
    const v = noSecret([
      { name: 'assets/index-a1.js', text: 'ok' },
      // Put together here so the repository holds no key-shaped string (M6-10's scan).
      { name: 'assets/chunk-b2.js', text: `const k="${'sb_secret_'}${'Fake-key_'.repeat(4)}";` },
    ]);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.why).toContain('assets/chunk-b2.js');
  });
  test('접두사 뒤 키 글자 8자부터 키로 본다: 7자는 통과, 8자는 실패', () => {
    const file = (n: number) => [{ name: 'a.js', text: `"${'sb_secret_'}${'k'.repeat(n)}"` }];
    expect(noSecret(file(7))).toEqual({ ok: true });
    expect(noSecret(file(8))).toMatchObject({ ok: false });
  });
  test('파일이 하나도 없으면 실패(묶음을 못 읽었다)', () => expect(noSecret([])).toMatchObject({ ok: false }));
});

describe('판정: publishable 키로 본 runs와 보드', () => {
  test('읽기 200 []와 쓰기 거부 → 닫힘', () => {
    expect(runsClosed(seen(200, '[]'), seen(401, DENIED))).toEqual({ ok: true });
    expect(runsClosed(seen(200, '[]'), seen(403, DENIED))).toEqual({ ok: true });
  });
  test.each([
    ['남의 기록이 읽힘', seen(200, '[{"id":1}]'), seen(401, DENIED)],
    ['표가 없음', seen(404, '{"code":"PGRST205"}'), seen(401, DENIED)],
    ['쓰기가 권한을 지나 제약에서만 막힘', seen(200, '[]'), seen(400, '{"code":"23502"}')],
    ['쓰기가 됨', seen(200, '[]'), seen(201)],
    ['지우기·고치기가 0줄로 됨', seen(200, '[]'), seen(204)],
  ])('%s → 실패', (_, read, write) => expect(runsClosed(read, write)).toMatchObject({ ok: false }));

  test('거부는 401·403이고 권한 오류다', () => {
    expect(refused(seen(401, DENIED))).toEqual({ ok: true });
    expect(refused(seen(204))).toMatchObject({ ok: false });
    expect(refused(seen(401, '{"code":"PGRST301"}'))).toMatchObject({ ok: false });
  });

  test('board_rows 200과 JSON 배열 → 열림', () => {
    expect(boardOpen(seen(200, '[]'))).toEqual({ ok: true });
    expect(boardOpen(seen(200, '[{"callsign":"송골"}]'))).toEqual({ ok: true });
  });
  test.each([
    ['함수 없음', seen(404, '{"code":"PGRST202"}')],
    ['권한 없음', seen(401, DENIED)],
    ['배열이 아님', seen(200, '{}')],
    ['JSON이 아님', seen(200, '<html>')],
  ])('board_rows %s → 실패', (_, s) => expect(boardOpen(s)).toMatchObject({ ok: false }));
});

describe('판정: 무료 프로젝트가 쉬어 멈춤', () => {
  const PAUSED = '프로젝트가 멈췄을 수 있다 — 대시보드에서 깨울 것';
  test.each([
    ['연결 실패', new TypeError('fetch failed')],
    ['500 응답', seen(500)],
    ['5xx 응답', seen(503)],
    ['540 응답', seen(540)],
  ])('Supabase 요청이 %s → 깨우라는 한 줄', (_, e) => expect(maybePaused(e)).toBe(PAUSED));
  test.each([
    ['키가 틀림(401)', seen(401, '{"message":"Invalid API key"}')],
    ['함수 없음(404)', seen(404)],
    ['499', seen(499)],
  ])('%s → 멈춤이 아니다', (_, e) => expect(maybePaused(e)).toBeNull());
});

describe('우회 토큰은 배포 출처에만', () => {
  const DEPLOY = 'https://observer-abc.vercel.app';
  const HEADER = { 'x-vercel-protection-bypass': 'tok' };
  test.each([
    `${DEPLOY}/`,
    `${DEPLOY}/api/submit-run`,
    `${DEPLOY}/assets/index-a1.js?v=1`,
  ])('%s → 헤더를 보낸다', (url) => expect(headersFor(url, `${DEPLOY}/`, 'tok')).toEqual(HEADER));
  test.each([
    'https://abcdefgh.supabase.co/rest/v1/runs',
    'https://observer-abc.vercel.app.evil.example/',
    'https://evil.example/?u=https://observer-abc.vercel.app',
    'https://observer-abc.vercel.app@evil.example/',
    'http://observer-abc.vercel.app/',
    'https://other.vercel.app/',
  ])('%s → 헤더 없음', (url) => expect(headersFor(url, DEPLOY, 'tok')).toEqual({}));
});
