import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { Input, SeedKind, TerrainData } from '@sim';
import { flatTerrain } from '../../tests/acceptance/terrain';
import { BASE_SCENARIO } from '@content/scenarios/base';
import { BASE } from '@content/scenarios/base';
import { BASE_MUNGYEONG } from '@content/scenarios/base-mungyeong';
import { TEST_PLACEMENT } from '../../tests/acceptance/placement';
import { pressStart, PrepPanel, type PrepState } from './PrepPanel';

const WEATHER = {
  visibilityM: 24000,
  cloudPct: 15,
  windFromDeg: 285,
  windSpeedTenthMs: 26,
  tempTenthC: 94,
  precipTenthMmH: 0,
  pressureHpa: 1023,
  humidityPct: 48,
};
const SCENARIOS = [BASE, BASE_MUNGYEONG].map((p) => ({ id: p.scenario.id, name: p.briefing.name, blurb: p.briefing.blurb }));
const PREP: PrepState = { phase: 'prep', op: BASE_SCENARIO.plannedOp, picked: false, reportDue: false };
const markup = (seed: number, seedKind: SeedKind, state = PREP, letters = 'CH', terrain: TerrainData = flatTerrain({ grid: { letters, e0: 40000, n0: 30000 } }), placement = BASE) =>
  renderToStaticMarkup(
    <PrepPanel
      state={state}
      scenario={placement.scenario}
      briefing={placement.briefing}
      terrain={terrain}
      seed={seed}
      seedKind={seedKind}
      weather={WEATHER}
      send={() => {}}
      queued={[]}
      live={state}
      preset={seedKind === 'practice' ? 'fog' : null}
      onPreset={() => {}}
      scenarios={SCENARIOS}
      mode="training"
      onMode={() => {}}
      gun="base"
      onGun={() => {}}
    />,
  );
const text = (...args: Parameters<typeof markup>) => markup(...args).replace(/<[^>]*>/g, '');

test('F-30: 시드 종류 표시', () => {
  const practice = text(1234, 'practice');
  expect(practice).toContain('연습 1234');
  expect(practice).toContain('랭킹 제외');
  const daily = text(20261106, 'daily');
  expect(daily).toContain('일일 20261106');
  expect(daily).not.toMatch(/연습 \d/);
  // The weather is shown with the seed.
  expect(daily).toContain('시정 24.0 km');
  expect(daily).toContain('바람 285° 2.6 m/s');
});

test('F-22: 판 정보 카드 — 시드 줄과 기상 바꾸기를 담는다', () => {
  const card = (html: string) => html.match(/<section aria-label="판 정보"[^>]*>(.*?)<\/section>/)?.[1] ?? '';
  const outside = (html: string) => html.replace(card(html), '');
  // At the very top of 작전 준비, before its title and the briefing.
  const practice = markup(1234, 'practice');
  expect(practice).toMatch(/^<section aria-label="작전 준비"><section aria-label="판 정보"/);
  // Practice: the seed line, the weather and the 기상 바꾸기 select, all in the card.
  expect(card(practice)).toContain('<b>시드</b> 연습 1234 — 랭킹 제외');
  expect(card(practice)).toContain('<b>기상</b> 시정 24.0 km');
  expect(card(practice)).toMatch(/<label>기상 바꾸기 <select>/);
  expect(practice).not.toContain('일일 · 읽기만');
  // Daily: no select, and the weather carries the dotted tag.
  const daily = markup(20261106, 'daily');
  expect(card(daily)).toContain('<b>시드</b> 일일 20261106 — 오늘은 모두 같은 배치·기상·편차로 경쟁');
  expect(card(daily)).toMatch(/<b>기상<\/b> 시정 24\.0 km[^<]*<span class="info-tag">일일 · 읽기만<\/span>/);
  expect(daily).not.toContain('<select');
  // Nothing of them is left in the briefing.
  for (const html of [practice, daily]) for (const word of ['시드', '기상</b>', '기상 바꾸기']) expect(outside(html)).not.toContain(word);
  // Only before the start: the one-line panel after it has no card.
  expect(markup(20261106, 'daily', { ...PREP, phase: 'live' })).not.toContain('판 정보');
});

test('#207: 사후강평 뒤에도 작전 개시 한 줄만', () => {
  const ended = markup(20261106, 'daily', { ...PREP, phase: 'ended' }, 'AB');
  expect(ended).not.toContain('판 정보');
  expect(ended).not.toContain('<button');
  expect(ended.replace(/<[^>]*>/g, '')).toBe('작전 개시 — 알파브라보 4512 3180 점령.');
  // A pending 위치 보고 is not asked for: the ended game takes no more input.
  expect(text(20261106, 'daily', { ...PREP, phase: 'ended', reportDue: true }, 'AB')).toBe('작전 개시 — 알파브라보 4512 3180 점령.');
});

test('F-30: 연습의 시나리오 — 카드의 시나리오 줄', () => {
  const card = (html: string) => html.match(/<section aria-label="판 정보"[^>]*>(.*?)<\/section>/)?.[1] ?? '';
  // Every game shows its 배치's name; the button says where it leads, and the list stays folded until it is pressed.
  const practice = card(markup(1234, 'practice'));
  expect(practice).toContain(`<b>시나리오</b> ${BASE.briefing.name}`);
  expect(practice).toMatch(/<button type="button" aria-expanded="false">시나리오 고르기<\/button>/);
  const daily = card(markup(20261106, 'daily'));
  expect(daily).toContain(`<b>시나리오</b> ${BASE.briefing.name}`);
  expect(daily).toMatch(/<button type="button" aria-expanded="false">시나리오 고르기 · 연습<\/button>/);
  for (const html of [practice, daily]) expect(html).not.toContain('scenario=');
  // In the card, after the seed line and before the mode and the weather (#130 Q2).
  expect(practice.indexOf('<b>시드</b>')).toBeLessThan(practice.indexOf('<b>시나리오</b>'));
  expect(practice.indexOf('<b>시나리오</b>')).toBeLessThan(practice.indexOf('<b>모드</b>'));
  expect(practice.indexOf('<b>모드</b>')).toBeLessThan(practice.indexOf('<b>기상</b>'));
});

test('F-22: 작전 준비 화면', () => {
  const prep = text(20261106, 'daily');
  // 적정 첫보, three NAIs with their 신뢰도, the two expected routes, the planned post and the 이동 한계선.
  expect(prep).toContain('적 보병 1개 중대(-)');
  expect(prep).toContain('NAI 1 서측 고개 — 적 정찰조 활동 첩보 (신뢰도 보통)');
  expect(prep).toContain('NAI 3 북쪽 능선 일대 — 적 박격포 진지 추정 (신뢰도 낮음)');
  expect(prep).toContain('중앙 접근로(가능성 높음), 서측 접근로(가능성 보통)');
  expect(prep).toContain('계획된 관측소 1번 고지 찰리호텔 4512 3180');
  expect(prep).toContain('이동 한계선');
  expect(prep).toContain('지도를 눌러 관측소 후보를 고르십시오');
  expect(text(20261106, 'daily', { ...PREP, op: { x: 3000, y: 2500 }, picked: true })).toContain('관측소 후보: 찰리호텔 4300 3250');

  // Once started: where the post stands, and the 위치 보고 when it is not the planned one.
  const live = { ...PREP, phase: 'live' as const, op: { x: 3000, y: 2500 }, reportDue: true };
  expect(text(20261106, 'daily', live)).toContain('작전 개시 — 찰리호텔 4300 3250 점령. 계획과 다른 위치이므로 기러기에게 위치를 보고하십시오.');
  expect(text(20261106, 'daily', { ...live, reportDue: false })).not.toContain('위치를 보고');
});

test('F-22: 방안 문자는 지형 자료에서 온다 (ADR 0006)', () => {
  const prep = text(20261106, 'daily', PREP, 'AB');
  expect(prep).toContain('계획된 관측소 1번 고지 알파브라보 4512 3180');
  expect(text(20261106, 'daily', { ...PREP, phase: 'live' }, 'AB')).toContain('작전 개시 — 알파브라보 4512 3180 점령.');
  expect(prep).not.toContain('찰리호텔');
});

test('F-22: 작전 개시 단추는 패널이 그린 상태가 아니라 지금의 관측소를 보낸다', () => {
  // The panel was drawn before the pick was stepped; the simulation has applied it since, and nothing is queued.
  const rendered: PrepState = { ...PREP, op: BASE_SCENARIO.plannedOp, picked: false };
  const live = { op: { x: 3000, y: 2500 } };
  const sent: Input[] = [];
  pressStart({ state: rendered, live, queued: [], send: (i) => void sent.push(i) });
  expect(sent).toEqual([{ a: 'start', v: [3000, 2500] }]);
  // A pick still queued wins over both.
  sent.length = 0;
  pressStart({ state: rendered, live, queued: [{ a: 'pick', v: [3100, 2600] }], send: (i) => void sent.push(i) });
  expect(sent).toEqual([{ a: 'start', v: [3100, 2600] }]);
});

test('F-22: 숲 속 후보는 시야가 가린다고 알린다', () => {
  // #25 follow-up (demo 931): a candidate under the canopy (surface 3 m or more above the ground) sees only trees.
  const picked = { ...PREP, op: { x: 320, y: 320 }, picked: true };
  const forest = flatTerrain();
  forest.surface.fill(105);
  expect(text(20261106, 'daily', picked, 'CH', forest)).toContain('관측소 후보: 찰리호텔 4032 3032 · 숲 속 — 시야 가림');
  expect(text(20261106, 'daily', picked)).not.toContain('숲 속');
});


test('F-22: 예비 관측소 줄', () => {
  const flat = (letters: string) => flatTerrain({ grid: { letters, e0: 40000, n0: 30000 } });
  // At the end of the 주의 글, after the planned post: each 예비 관측소 by its map label and 방안좌표.
  expect(text(20261106, 'daily', PREP, 'CH', flat('CH'), TEST_PLACEMENT)).toContain(
    '시험 주의. 계획된 관측소 9번 마루 찰리호텔 4512 3180. 예비 관측소 예비 1 찰리호텔 4400 3100, 예비 2 찰리호텔 4600 3090.',
  );
  expect(text(20261106, 'daily', PREP, 'AB', flat('AB'), TEST_PLACEMENT)).toContain('예비 1 알파브라보 4400 3100, 예비 2 알파브라보 4600 3090.');
  // No 예비 관측소, no line: the 주의 글 ends at the planned post.
  const none = { ...TEST_PLACEMENT, scenario: { ...TEST_PLACEMENT.scenario, reserveOps: [] } };
  for (const placement of [BASE, none]) {
    const prep = text(20261106, 'daily', PREP, 'CH', flat('CH'), placement);
    expect(prep).not.toContain('예비');
    expect(prep).toContain('찰리호텔 4512 3180.지도를 눌러');
  }
});

test('F-22: 자료 출처 줄', () => {
  const CREDITS = ['국토지리정보원 수치표고모델', 'OpenStreetMap 기여자 (ODbL)'];
  const terrain = { ...flatTerrain(), credits: CREDITS };
  const prep = markup(20261106, 'daily', PREP, 'CH', terrain, BASE_MUNGYEONG);
  // At the very bottom, after 작전 개시, one small line each, in order.
  expect(prep).toMatch(/<\/button><p><small>국토지리정보원 수치표고모델<\/small><\/p><p><small>OpenStreetMap 기여자 \(ODbL\)<\/small><\/p><\/section>$/);
  // No credits (the mock land): nothing more is drawn.
  for (const placement of [BASE, BASE_MUNGYEONG]) expect(markup(20261106, 'daily', PREP, 'CH', flatTerrain(), placement)).toMatch(/<\/button><\/section>$/);
  // Only on 작전 준비: the one-line panel after the start has none.
  expect(text(20261106, 'daily', { ...PREP, phase: 'live' }, 'CH', terrain)).not.toContain('OpenStreetMap');
});

test('작전 준비: 호출부호 안내 한 줄은 판 정보 카드 바로 아래, 입력 칸이 가리키는 id로 (#262 §4)', () => {
  const NOTE = '<p id="callsign-note">호출부호는 이 브라우저에 묶입니다. 브라우저 데이터를 지우거나 다른 기기를 쓰면 호출부호와 기록을 되찾을 수 없습니다.</p>';
  const under = new RegExp(`</section>${NOTE}<h2>작전 준비 — 관측소 선정</h2>`);
  for (const seedKind of ['daily', 'practice'] as const) expect(markup(20261106, seedKind)).toMatch(under);
  // A 튜토리얼 판 shows it too: its callsign is the same browser's.
  const tutorial = renderToStaticMarkup(
    <PrepPanel state={PREP} scenario={BASE.scenario} briefing={BASE.briefing} terrain={flatTerrain()} seed={1} seedKind="practice" weather={WEATHER} send={() => {}} queued={[]} live={PREP} preset={null} onPreset={() => {}} scenarios={SCENARIOS} mode="training" onMode={() => {}} gun="base" onGun={() => {}} tutorial />,
  );
  expect(tutorial).toMatch(under);
  // Only while the callsign can change: gone with 작전 개시.
  expect(markup(20261106, 'daily', { ...PREP, phase: 'live' })).not.toContain('callsign-note');
});
