import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { RADIO_GRAMMAR } from '@content/radio/grammar';
import { QuickRef, quickRefContent, syncQuickRefDialog } from './QuickRef';

const text = (html: string) => html.replace(/<[^>]*>/g, '');

test('교신 빠른 참조: 6단계 사격 임무 예문, 포병 숫자표(0-9), 4개 읽기 규칙, 음성 문자, 핵심 요약 7항목을 생성한다', () => {
  const ch = quickRefContent('CH');

  expect(ch.gridLetters).toBe('CH');
  expect(ch.gridPhonetic).toBe('찰리호텔');

  expect(ch.digits).toEqual([
    { digit: 0, word: '공' },
    { digit: 1, word: '하나' },
    { digit: 2, word: '둘' },
    { digit: 3, word: '삼' },
    { digit: 4, word: '넷' },
    { digit: 5, word: '오' },
    { digit: 6, word: '여섯' },
    { digit: 7, word: '칠' },
    { digit: 8, word: '팔' },
    { digit: 9, word: '아홉' },
  ]);

  expect(ch.phonetic).toHaveLength(26);
  expect(ch.phonetic.filter((p) => p.active).map((p) => [p.letter, p.word])).toEqual([
    ['C', '찰리'],
    ['H', '호텔'],
  ]);
  expect(ch.phonetic.filter((p) => !p.active)).toHaveLength(24);

  expect(ch.rules.map((r) => [r.id, r.example, r.spoken])).toEqual([
    ['digits', '4720', '넷칠둘공'],
    ['hundreds', '250 / 60', '둘백오십 / 여섯십'],
    ['rounds', '3발', '삼발'],
    ['phonetic', 'CH', '찰리호텔'],
  ]);

  expect(ch.flow.map((s) => s.id)).toEqual(['call', 'location', 'description', 'ready', 'correction', 'effect']);
  const flowLines = Object.fromEntries(ch.flow.map((s) => [s.id, s.samples.map((x) => x.text)]));
  expect(flowLines.call).toEqual(['기러기, 여기는 갈매기, 조정, 이상.', '기러기, 여기는 갈매기, 효력사, 이상.']);
  expect(flowLines.location).toEqual([
    '좌표 찰리호텔 넷칠둘공 삼공오공, 이상.',
    '극좌표, 방위각 하나여섯둘공, 거리 하나오공공, 이상.',
  ]);
  expect(flowLines.description).toEqual(['공격중인 적 보병 1개 소대, 포대 삼발, 이상.']);
  expect(flowLines.ready).toEqual(['포대 사격준비 끝.', '준비 쏴.']);
  expect(flowLines.correction).toEqual([
    '방향 하나여섯공공, 좌로 여섯십, 늘리기 둘백, 이상.',
    '우로 넷십, 줄이기 하나백, 효력사, 이상.',
  ]);
  expect(flowLines.effect).toEqual([
    '임무끝, 적 보병소대 무력화.',
    '적 보병소대 효과 미흡, 재효력사, 동제원, 포대 삼발, 이상.',
  ]);

  expect(ch.terms.map((t) => t.id)).toEqual(['fuze', 'endings', 'danger_close', 'shift', 'same_data', 'position_report', 'combat_readback']);
  const term = Object.fromEntries(ch.terms.map((t) => [t.id, t]));
  expect(term.fuze!.summary).toContain('순발신관');
  expect(term.fuze!.summary).toContain('접근신관');
  expect(term.endings!.summary).toContain('이상');
  expect(term.endings!.summary).toContain('잠깐대기');
  expect(term.endings!.summary).toContain('기러기');
  expect(term.endings!.summary).toContain('여기는');
  expect(term.danger_close!.summary).toContain('600 m');
  expect(term.danger_close!.summary).toContain('100 m');
  expect(term.danger_close!.sample).toContain('조정 후 효력사');
  expect(term.danger_close!.sample).toContain('수정량 100 이하로 재송신');
  expect(term.shift!.sample).toBe(
    '전이, 표적번호 알파브라보 하나공공하나, 방향 하나여섯공공, 우로 여섯십, 늘리기 둘백, 미상 표적, 포대 삼발, 효력사, 이상.',
  );
  expect(term.position_report!.sample).toBe(
    '기러기, 여기는 갈매기, 관측소 이동 끝, 현 위치 좌표 찰리호텔 넷하나둘공 삼둘팔공, 이상.',
  );
  expect(term.combat_readback!.summary).toContain('사격지휘통보');
  expect(term.combat_readback!.summary).toContain('하나발 떴다');
  expect(term.combat_readback!.summary).toContain('마감탄 떴다');

  // Switching gridLetters updates active phonetic letters and all grid examples without stale CH text.
  const ab = quickRefContent('AB');
  expect(ab.gridPhonetic).toBe('알파브라보');
  expect(ab.phonetic.filter((p) => p.active).map((p) => p.letter)).toEqual(['A', 'B']);
  expect(ab.rules.find((r) => r.id === 'phonetic')?.spoken).toBe('알파브라보');
  expect(ab.flow.find((s) => s.id === 'location')?.samples[0]?.text).toBe('좌표 알파브라보 넷칠둘공 삼공오공, 이상.');
  expect(ab.terms.find((t) => t.id === 'position_report')?.sample).toContain('현 위치 좌표 알파브라보');
});

test('교신 빠른 참조: ADR 0004 단일 원천 — RADIO_GRAMMAR 변경이 즉시 반영된다', () => {
  const prevZero = RADIO_GRAMMAR.digits.words[0]!;
  const prevC = RADIO_GRAMMAR.phonetic.words.C;
  const prevAdd = RADIO_GRAMMAR.tables.rangeDir.add.text;
  const prevVt = RADIO_GRAMMAR.tables.fuze.vt.text;
  const prevOver = RADIO_GRAMMAR.endings.over.text;
  const prevIneffective = RADIO_GRAMMAR.tables.effect.ineffective.text;
  try {
    RADIO_GRAMMAR.digits.words[0] = '영시험';
    RADIO_GRAMMAR.phonetic.words.C = '씨시험';
    RADIO_GRAMMAR.tables.rangeDir.add.text = '연장시험';
    RADIO_GRAMMAR.tables.fuze.vt.text = '시한시험';
    RADIO_GRAMMAR.endings.over.text = '끝시험';
    RADIO_GRAMMAR.tables.effect.ineffective.text = '제압시험';

    const html = renderToStaticMarkup(<QuickRef gridLetters="CH" covered={false} />);
    const plain = text(html);
    expect(plain).toContain('영시험');
    expect(plain).toContain('씨시험호텔');
    expect(plain).toContain('연장시험 둘백');
    expect(plain).toContain('시한시험');
    expect(plain).toContain('끝시험');
    expect(plain).toContain('제압시험');
    expect(plain).not.toContain('찰리호텔');
    expect(plain).not.toContain('늘리기 둘백');
    expect(plain).not.toContain('접근신관');
    expect(plain).not.toContain('효과 미흡');
  } finally {
    RADIO_GRAMMAR.digits.words[0] = prevZero;
    RADIO_GRAMMAR.phonetic.words.C = prevC;
    RADIO_GRAMMAR.tables.rangeDir.add.text = prevAdd;
    RADIO_GRAMMAR.tables.fuze.vt.text = prevVt;
    RADIO_GRAMMAR.endings.over.text = prevOver;
    RADIO_GRAMMAR.tables.effect.ineffective.text = prevIneffective;
  }
});

test('교신 빠른 참조: 마크업, 3개 구역, 단축키 미부여, covered 숨김·닫기 계약', () => {
  const openHtml = renderToStaticMarkup(<QuickRef gridLetters="CH" covered={false} />);
  expect(openHtml).toBe(renderToStaticMarkup(<QuickRef gridLetters="CH" covered={false} />));
  expect(openHtml).toMatch(/<button type="button">교신 절차<\/button>/);
  expect(openHtml).not.toContain('<kbd');
  expect(openHtml).toMatch(/<dialog[^>]*aria-labelledby="quickref-title"/);
  expect(openHtml).toContain('<h2 id="quickref-title">교신 빠른 참조</h2>');
  expect(openHtml).toMatch(/<form method="dialog"[^>]*><button>닫기<\/button><\/form>/);
  expect(openHtml.match(/<section\b/g)).toHaveLength(3);
  expect(openHtml.match(/data-active="true"/g)).toHaveLength(2);
  // Any <output> present must declare aria-live="off".
  const outputs = openHtml.match(/<output\b[^>]*>/g) ?? [];
  for (const tag of outputs) expect(tag).toContain('aria-live="off"');

  const abHtml = renderToStaticMarkup(<QuickRef gridLetters="AB" covered={false} />);
  expect(text(abHtml)).toContain('알파브라보');
  expect(text(abHtml)).not.toContain('찰리호텔');

  // Standard pause (covered === true): trigger button hidden and content omitted.
  const coveredHtml = renderToStaticMarkup(<QuickRef gridLetters="CH" covered={true} />);
  expect(coveredHtml).not.toContain('교신 절차');
  expect(coveredHtml).not.toContain('사격 임무');

  // Dialog close sync boundary: close() runs only when covered === true && dialog.open === true.
  let closed = 0;
  const makeDialog = (open: boolean) => ({
    open,
    close() {
      closed++;
      this.open = false;
    },
  });

  const openDlg = makeDialog(true);
  syncQuickRefDialog(openDlg, false);
  expect(closed).toBe(0);
  expect(openDlg.open).toBe(true);

  syncQuickRefDialog(openDlg, true);
  expect(closed).toBe(1);
  expect(openDlg.open).toBe(false);

  syncQuickRefDialog(openDlg, true);
  expect(closed).toBe(1);

  syncQuickRefDialog(makeDialog(false), true);
  expect(closed).toBe(1);

  syncQuickRefDialog(null, true);
  expect(closed).toBe(1);
});
