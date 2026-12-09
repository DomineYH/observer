import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import type { Account } from '@adapters/index';
import { CALLSIGN_NOTE_ID, CallsignForm, pressClaim } from './CallsignForm';

type Answer = Awaited<ReturnType<Account['claim']>>;

test('호출부호: 계정이 답하는 동안 정하기를 잠그고, 일시 실패는 기존 경고 자리의 문장이다 (#262 §4)', async () => {
  let answer!: (a: Answer) => void;
  const claim = vi.fn(() => new Promise<Answer>((r) => (answer = r)));
  const busy: boolean[] = [];
  const refused: (string | null)[] = [];
  const pressed = pressClaim(claim, ' 참새12 ', (b) => busy.push(b), (t) => refused.push(t));
  expect(busy).toEqual([true]);
  expect(claim).toHaveBeenCalledExactlyOnceWith(' 참새12 ');
  answer({ ok: false, reason: 'unavailable' });
  await pressed;
  expect(busy).toEqual([true, false]);
  expect(refused).toEqual(['지금은 호출부호를 정할 수 없습니다. 잠시 뒤 다시 하십시오.']);
});

test('호출부호: 받아들여지면 경고가 사라지고, 계정이 던져도 잠금은 풀린다', async () => {
  const busy: boolean[] = [];
  const refused: (string | null)[] = [];
  await pressClaim(async () => ({ ok: true, callsign: '참새12' }), '참새12', (b) => busy.push(b), (t) => refused.push(t));
  expect(busy).toEqual([true, false]);
  expect(refused).toEqual([null]);
  busy.length = 0;
  await expect(pressClaim(() => Promise.reject(new Error('down')), '참새12', (b) => busy.push(b), () => {})).rejects.toThrow('down');
  expect(busy).toEqual([true, false]);
});

test('호출부호: 바꿀 수 있는 동안만 입력 칸이 작전 준비의 안내를 가리킨다', () => {
  const claim = async () => ({ ok: true as const, callsign: '참새12' });
  const editable = renderToStaticMarkup(<CallsignForm callsign="참새12" editable claim={claim} />);
  expect(editable).toContain(`aria-describedby="${CALLSIGN_NOTE_ID}"`);
  expect(editable).toMatch(/<button>정하기<\/button>/);
  const locked = renderToStaticMarkup(<CallsignForm callsign="참새12" editable={false} claim={claim} />);
  expect(locked).not.toContain('aria-describedby');
  expect(locked).toMatch(/<button disabled="">정하기<\/button>/);
});
