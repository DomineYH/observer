// 교신 빠른 참조 자료 생성 (#238, #227): pure static quick-reference builder sourced strictly from RADIO_GRAMMAR
// and src/ui/radio/ (ADR 0004), with zero React or live simulation dependencies.
import type { RadioUtterance } from '@sim';
import { RADIO_GRAMMAR } from '@content/radio/grammar';
import { digits, hundreds, phonetic, rounds } from './radio/readings';
import { radioSentence, spoken, type RadioNames } from './radio/sentence';

export interface QuickRefStep {
  readonly id: 'call' | 'location' | 'description' | 'ready' | 'correction' | 'effect';
  readonly title: string;
  readonly samples: readonly { readonly label?: string; readonly text: string }[];
}

export interface QuickRefRule {
  readonly id: 'digits' | 'hundreds' | 'rounds' | 'phonetic';
  readonly title: string;
  readonly example: string;
  readonly spoken: string;
}

export interface QuickRefTerm {
  readonly id: 'fuze' | 'endings' | 'danger_close' | 'shift' | 'position_report' | 'combat_readback';
  readonly title: string;
  readonly summary: string;
  readonly sample?: string;
}

export interface QuickRefData {
  readonly gridLetters: string;
  readonly gridPhonetic: string;
  readonly flow: readonly QuickRefStep[];
  readonly digits: readonly { readonly digit: number; readonly word: string }[];
  readonly rules: readonly QuickRefRule[];
  readonly phonetic: readonly { readonly letter: string; readonly word: string; readonly active: boolean }[];
  readonly terms: readonly QuickRefTerm[];
}

const SAMPLE_CALLSIGN = '갈매기';

const say = (u: RadioUtterance, names: RadioNames): string => spoken(radioSentence(u, names));
const phrase = (u: RadioUtterance, names: RadioNames): string => say(u, names).replace(/\.$/, '');
const fdcBody = (kind: 'danger_close_adjust_first' | 'danger_close_resend', names: RadioNames): string => {
  const header = `${names.callsign}, ${RADIO_GRAMMAR.here.text} ${RADIO_GRAMMAR.battery.text}, `;
  return phrase({ speaker: 'fdc', ending: 'none', kind }, names).replace(header, '');
};

/** Derives all static quick-reference digits, phonetic letters, terms, reading examples, and 6-step utterances from RADIO_GRAMMAR. */
export function quickRefContent(gridLetters: string): QuickRefData {
  const names: RadioNames = { callsign: SAMPLE_CALLSIGN, gridLetters };
  const { battery, here, endings, tables } = RADIO_GRAMMAR;
  const active = new Set([...gridLetters]);
  const gridPhonetic = phonetic(gridLetters);
  const mtoWord = say(
    { speaker: 'fdc', ending: 'none', kind: 'mto', slots: { fuze: 'quick', rounds: 3, control: 'ready', targetNumber: 1001 } },
    names,
  ).split(',')[0]!;
  const shotPhrase = phrase({ speaker: 'fdc', ending: 'none', kind: 'shot' }, names);
  const roundsCompletePhrase = phrase({ speaker: 'fdc', ending: 'none', kind: 'rounds_complete' }, names);

  return {
    gridLetters,
    gridPhonetic,
    flow: [
      {
        id: 'call',
        title: '경고명령',
        samples: [
          { label: tables.warning.adjust.text, text: say({ speaker: 'observer', ending: 'over', kind: 'call', slots: { warning: 'adjust' } }, names) },
          { label: tables.warning.ffe.text, text: say({ speaker: 'observer', ending: 'over', kind: 'call', slots: { warning: 'ffe' } }, names) },
        ],
      },
      {
        id: 'location',
        title: '표적위치',
        samples: [
          { label: '좌표', text: say({ speaker: 'observer', ending: 'over', kind: 'location', slots: { method: 'grid', easting: 4720, northing: 3050 } }, names) },
          { label: '극좌표', text: say({ speaker: 'observer', ending: 'over', kind: 'location', slots: { method: 'polar', azimuth: 1620, distance: 1500 } }, names) },
        ],
      },
      {
        id: 'description',
        title: '표적성질',
        samples: [
          {
            text: say(
              {
                speaker: 'observer',
                ending: 'over',
                kind: 'description',
                slots: { targetType: 'infantry', activity: 'attacking', unit: 'platoon', rounds: 3, fuzeRequest: 'none', control: 'ready', dangerClose: 0 },
              },
              names,
            ),
          },
        ],
      },
      {
        id: 'ready',
        title: '사격준비 끝',
        samples: [
          { label: battery.text, text: say({ speaker: 'fdc', ending: 'none', kind: 'ready', slots: {} }, names) },
          { label: '지명사', text: say({ speaker: 'observer', ending: 'none', kind: 'fire' }, names) },
        ],
      },
      {
        id: 'correction',
        title: '수정 · 효력사',
        samples: [
          {
            label: tables.warning.adjust.text,
            text: say(
              { speaker: 'observer', ending: 'over', kind: 'correction', slots: { direction: 1600, lateralDir: 'left', lateral: 60, rangeDir: 'add', range: 200, next: 'adjust' } },
              names,
            ),
          },
          {
            label: tables.warning.ffe.text,
            text: say(
              { speaker: 'observer', ending: 'over', kind: 'correction', slots: { lateralDir: 'right', lateral: 40, rangeDir: 'drop', range: 100, next: 'ffe' } },
              names,
            ),
          },
        ],
      },
      {
        id: 'effect',
        title: `효과 관측 (${tables.effect.destroyed.text}·${tables.effect.neutralized.text}·${tables.effect.ineffective.text})`,
        samples: [
          {
            label: '임무끝',
            text: say({ speaker: 'observer', ending: 'none', kind: 'end_of_mission', slots: { targetName: 'infantry', named: 1, effect: 'neutralized' } }, names),
          },
          {
            label: '재효력사',
            text: say({ speaker: 'observer', ending: 'over', kind: 'repeat', slots: { targetName: 'infantry', named: 1, effect: 'ineffective', rounds: 3 } }, names),
          },
        ],
      },
    ],
    digits: RADIO_GRAMMAR.digits.words.map((word, digit) => ({ digit, word })),
    rules: [
      { id: 'digits', title: '한 자리씩 (방안좌표·방향)', example: '4720', spoken: digits(4720, 4) },
      { id: 'hundreds', title: '백·십 단위 (수정 거리)', example: '250 / 60', spoken: `${hundreds(250)} / ${hundreds(60)}` },
      { id: 'rounds', title: '발수', example: '3발', spoken: rounds(3) },
      { id: 'phonetic', title: '음성 문자 (현재 전장 방안 문자)', example: gridLetters, spoken: gridPhonetic },
    ],
    phonetic: Object.entries(RADIO_GRAMMAR.phonetic.words).map(([letter, word]) => ({ letter, word, active: active.has(letter) })),
    terms: [
      {
        id: 'fuze',
        title: '신관',
        summary: `${tables.fuze.quick.text}(기본·지표 파열) · ${tables.fuze.vt.text}(공중 파열·엄폐 보병)`,
      },
      {
        id: 'endings',
        title: '끝말',
        summary: `${endings.over.text}(상대 응답 대기) · ${endings.wait.text}(이어서 송신) · 머리말 "${battery.text}, ${here.text} …"`,
      },
      {
        id: 'danger_close',
        title: '위험근접',
        summary: `아군 600 m 이내 — ${tables.warning.adjust.text} 후 ${tables.warning.ffe.text}, 수정량 축당 100 m 상한`,
        sample: `${fdcBody('danger_close_adjust_first', names)} · ${fdcBody('danger_close_resend', names)}`,
      },
      {
        id: 'shift',
        title: '전이사격',
        summary: `이전 표적번호 기준 수정으로 새 표적 즉시 ${tables.warning.ffe.text}`,
        sample: say(
          {
            speaker: 'observer',
            ending: 'over',
            kind: 'shift',
            slots: { targetNumber: 1001, direction: 1600, lateralDir: 'right', lateral: 60, rangeDir: 'add', range: 200, targetType: 'unknown', rounds: 3, dangerClose: 0 },
          },
          names,
        ),
      },
      {
        id: 'same_data',
        title: '동제원',
        summary: '수정 없이 같은 제원으로 다시 쏘기',
      },
      {
        id: 'position_report',
        title: '위치 보고',
        summary: '계획 관측소와 50 m 초과 이탈·이동 뒤 필수',
        sample: say({ speaker: 'observer', ending: 'over', kind: 'position_report', slots: { easting: 4120, northing: 3280 } }, names),
      },
      {
        id: 'combat_readback',
        title: '실전 복창',
        summary: `실전 모드에서 ${battery.text}의 ${mtoWord}·${shotPhrase}·${roundsCompletePhrase}은 그대로 복창해야 다음 송신 가능`,
      },
    ],
  };
}
