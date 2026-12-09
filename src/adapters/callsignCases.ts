// 호출부호 사례 표: clean callsigns and what the rules say of each, run by the browser check and the DB check alike.
export const CALLSIGN_CASES: readonly { callsign: string; fault: 'format' | 'reserved' | null }[] = [
  { callsign: '참새12', fault: null },
  { callsign: 'Kim', fault: null },
  { callsign: 'ab12CD34', fault: null },
  // Lengths 1, 2, 8 and 9.
  { callsign: '가', fault: 'format' },
  { callsign: '가나', fault: null },
  { callsign: '가나다라마바사아', fault: null },
  { callsign: '가나다라마바사아자', fault: 'format' },
  // Both ends of 가–힣, and the code points just outside them.
  { callsign: '가힣', fault: null },
  { callsign: '꯿꯿', fault: 'format' },
  { callsign: '힤힤', fault: 'format' },
  { callsign: '참 새', fault: 'format' },
  { callsign: '참새!', fault: 'format' },
  { callsign: '<b>x</b>', fault: 'format' },
  { callsign: 'ㄱㅏ', fault: 'format' }, // 호환 자모
  { callsign: '기러기', fault: 'reserved' },
  { callsign: '송골매', fault: 'reserved' },
  { callsign: '독수리포대', fault: 'reserved' },
  { callsign: '관측', fault: 'reserved' },
  { callsign: '운영자', fault: 'reserved' },
  { callsign: 'admin', fault: 'reserved' },
  { callsign: 'test', fault: 'reserved' },
  { callsign: '갈매기', fault: 'reserved' },
  { callsign: 'ADMIN', fault: 'reserved' },
  { callsign: 'Test', fault: 'reserved' },
];
