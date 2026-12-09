import { expect, test } from 'vitest';
import { memoryStorage } from '../../tests/acceptance/storage';
import { callsignFault, cleanCallsign, RESERVED } from './callsign';
import { CALLSIGN_CASES } from './callsignCases';
import { mockAccount } from './mock/account';

test('호출부호 사례 표', () => {
  for (const { callsign, fault } of CALLSIGN_CASES) expect(callsignFault(cleanCallsign(callsign)), callsign).toBe(fault);
  // Every reserved word is a row, so the DB check sees the same list.
  for (const r of RESERVED) expect(CALLSIGN_CASES).toContainEqual({ callsign: r, fault: 'reserved' });
});

test('호출부호: 갈매기는 예약어', async () => {
  expect(RESERVED).toContain('갈매기');
  expect(await mockAccount(memoryStorage()).claim('갈매기')).toEqual({ ok: false, reason: 'reserved' });
});

test('호출부호: 앞뒤 공백을 떼고 NFC로 맞춘다', async () => {
  const decomposed = '참새'; // 참새, 풀어 쓴 첫가끝 자모
  expect(cleanCallsign(` ${decomposed} `)).toBe('참새');
  expect(await mockAccount(memoryStorage()).claim(decomposed)).toEqual({ ok: true, callsign: '참새' });
});
