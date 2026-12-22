import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { ScoreChange, ScoreReason } from '@sim';
import { HeadBand } from './HeadBand';
import { ScoreLogDialog } from './ScoreLog';

const markup = (score: number, entries: readonly ScoreChange[]) => renderToStaticMarkup(<ScoreLogDialog ref={null} score={score} entries={entries} />);
const rows = (html: string) => [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((m) => m[1]!.replace(/<[^>]*>/g, ' ').replace(/ +/g, ' ').trim());

test('점수 내역: 가점과 감점의 사유와 증감량을 새것부터 보인다. 같은 때의 증감을 모두 더하면 합계다', () => {
  const html = markup(-70, [
    { tick: 200, reason: 'found', delta: 10 },
    { tick: 2400, reason: 'broken', delta: 100 },
    { tick: 2400, reason: 'early', delta: 50 },
    { tick: 2400, reason: 'friendly_hit', delta: -200 },
    { tick: 2400, reason: 'friendly_loss_ours', delta: -30, count: 3 },
  ]);
  expect(rows(html)).toEqual([
    '02:00 아군 손실 (아군 포탄, 3명) -30',
    '02:00 아군 근접 탄착 -200',
    '02:00 조기 격퇴 +50',
    '02:00 적 무력화 +100',
    '00:10 탐지 +10',
  ]);
  expect(html).toContain('합계 -70점');
});

test('점수 내역: 모든 사유에 우리말 이름이 있다', () => {
  const names: [ScoreReason, string][] = [
    ['found', '탐지'],
    ['sized', '적정 확인'],
    ['broken', '적 무력화'],
    ['destroyed', '적 파괴'],
    ['early', '조기 격퇴'],
    ['report_right', '전과 보고 일치'],
    ['report_wrong', '전과 보고 불일치'],
    ['danger_missed', '위험근접 미선언'],
    ['mortar_shell', '박격포 피탄'],
    ['apc_fire', '적 직사화기 사격'],
    ['friendly_loss_fire', '아군 손실 (적 사격)'],
    ['friendly_loss_mortar', '아군 손실 (박격포)'],
    ['friendly_loss_ours', '아군 손실 (아군 포탄)'],
    ['friendly_hit', '아군 근접 탄착'],
    ['overrun', '진지 돌파'],
    ['observer_lost', '관측반 전투 불능'],
  ];
  const html = markup(0, names.map(([reason]) => ({ tick: 0, reason, delta: 1 })));
  expect(rows(html)).toEqual(names.map(([, name]) => `00:00 ${name} +1`).reverse());
});

test('점수 내역: 변동이 없으면 없다고 말한다', () => {
  const html = markup(0, []);
  expect(html).toContain('아직 점수 변동이 없습니다.');
  expect(html).toContain('합계 0점');
  expect(rows(html)).toEqual([]);
});

test('머리띠의 점수: 내역을 여는 단추는 점수 옆에 있고 점수를 품지 않으며 글자를 늘리지 않는다', () => {
  const html = renderToStaticMarkup(
    <HeadBand tick={0} score={30} rounds={0} mode="standard" speed={1} paused={false} phase="live" onSpeed={() => {}} onPause={() => {}} onScoreClick={() => {}} />,
  );
  expect(html).toContain('<output aria-live="off" aria-label="점수">30</output>');
  expect(html).toMatch(/<button type="button"[^>]*aria-label="점수 내역" aria-haspopup="dialog"><\/button>/);
  expect(html.match(/<header>(.*)<\/header>/)![1]!.replace(/<[^>]*>/g, '')).toBe('OBSERVER 포병 관측·목업경과 00:00점수 30사용 탄 0발일시정지표준×1메뉴');
});
