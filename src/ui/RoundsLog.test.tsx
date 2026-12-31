import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { RadioEvent } from '@sim';
import { CALL_FFE, corr, DESC_UNKNOWN, EOM, openRadio, started, toReady, untilTaken } from '../../tests/acceptance/mission';
import { RoundsLogDialog } from './RoundsLog';

function game() {
  const sim = started();
  const lines: RadioEvent[] = [];
  const step = sim.step.bind(sim);
  sim.step = (inputs) => {
    const result = step(inputs);
    for (const e of result.events) if (e.type === 'radio') lines.push(e);
    return result;
  };
  openRadio(sim);
  const view = (missions = sim.state.missions) =>
    renderToStaticMarkup(<RoundsLogDialog ref={null} rounds={sim.record().roundsTotal} missions={missions} lines={lines} gunCount={6} />);
  return { sim, view };
}

test('사용 탄 내역은 조정 1발과 포대 6문이 문당 3발씩 다섯 번 쏜 90발을 합산한다', () => {
  const { sim, view } = game();
  toReady(sim);
  expect(view()).toContain('합계 0발');
  expect(view()).toContain('아직 발사한 탄이 없습니다.');
  untilTaken(sim, corr(1250, 'right', 100, 'add', 0, 'ffe'));
  expect(view()).toContain('AB1001 · 1발 · 조정 1발');
  for (let i = 0; i < 4; i++) untilTaken(sim, { a: 'repeat', v: ['ineffective', 3] }, 4000);
  untilTaken(sim, EOM('ineffective'), 4000);
  expect(view()).toContain('합계 91발');
  expect(view()).toContain('AB1001 · 91발 · 조정 1발 + 효력사 6문 × 3발 × 5회');
});

test('사용 탄 내역은 최초 확정량을 유지하고 재효력사는 발사 시점부터 비행 중인 탄까지 센다', () => {
  const { sim, view } = game();
  toReady(sim, DESC_UNKNOWN, CALL_FFE);
  untilTaken(sim, { a: 'repeat', v: ['ineffective', 2] }, 4000);
  const m = sim.state.missions[0]!;
  expect(view()).toContain('AB1001 · 18발 · 효력사 6문 × 3발 × 1회');
  for (let i = 0; i < 1000 && !m.flights.length; i++) sim.step([]);
  expect(m.flights).toHaveLength(12);
  expect(view()).toContain('AB1001 · 30발 · 효력사 6문 × 3발 × 1회 + 효력사 6문 × 2발 × 1회');
  expect(view([{ ...m, description: { ...m.description!, rounds: 4 } }])).toContain('최초 요청 4발 → 확정 3발');
});

test('실전에서 복창 전인 사격지휘통보의 표적번호와 발수는 내역에 노출하지 않는다', () => {
  const { sim, view } = game();
  toReady(sim, DESC_UNKNOWN, CALL_FFE);
  untilTaken(sim, EOM('ineffective'), 4000);
  const html = view([{ ...sim.state.missions[0]!, readback: { mto: true, shot: true, rounds_complete: true, correcting: false } }]);
  expect(html).toContain('사격지휘통보 복창 대기 중 · 18발');
  expect(html).not.toContain('AB1001');
  expect(html).not.toContain('효력사 6문 × 3발');
});
