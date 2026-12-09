// 호출부호 규칙 (PRD 10.1, #251): shared by the mock and the real 계정; the DB checks the same rows (callsignCases.ts).
const CALLSIGN = /^[가-힣A-Za-z0-9]{2,8}$/;
/** 상급·포대·운영자 계열 이름 (B5: 송골매 added; 갈매기 is the unnamed placeholder). Matched without regard to case. */
export const RESERVED: readonly string[] = ['기러기', '송골매', '독수리포대', '관측', '운영자', 'admin', 'test', '갈매기'];

/** What the browser checks: the input without surrounding spaces, in NFC. */
export const cleanCallsign = (input: string): string => input.trim().normalize('NFC');

/** Format, then reserved, for a clean callsign; `taken` is the 계정's to know. */
export const callsignFault = (c: string): 'format' | 'reserved' | null =>
  !CALLSIGN.test(c) ? 'format' : RESERVED.some((r) => r.toLowerCase() === c.toLowerCase()) ? 'reserved' : null;
