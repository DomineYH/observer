// 기록 보관소 계약 사례 (#256, #257): what every RecordArchive does, run on the mock and on the real one. Data only: the
// test files run each case, so no test runner here. `s` is a valid submission under the archive's own callsign.
import type { RecordArchive, Submission } from './index';

export interface ArchiveCase {
  name: string;
  act(archive: RecordArchive, s: Submission): Promise<unknown>;
  want: unknown;
}

const scored = (s: Submission, score: number): Submission => ({ ...s, record: { ...s.record, score } });

export const ARCHIVE_CASES: readonly ArchiveCase[] = [
  { name: '빈 보관소의 내 기록은 비어 있다', act: (a) => a.mine(), want: [] },
  {
    name: '제출하면 호출부호·판 기록·재생 자료 머리가 돌아온다',
    async act(a, s) {
      const r = await a.submit(scored(s, 1234));
      return { callsign: r.callsign === s.callsign, score: r.record.score, scenario: r.replay.scenario.id === s.replay.scenario.id, inputs: 'inputs' in r.replay };
    },
    want: { callsign: true, score: 1234, scenario: true, inputs: false },
  },
  {
    name: '제출한 판이 내 기록 맨 위에 선다, 입력 기록 없이',
    async act(a, s) {
      await a.submit(scored(s, 100));
      await a.submit(scored(s, 200));
      return (await a.mine()).map((r) => [r.record.score, 'inputs' in r.replay]);
    },
    want: [[200, false], [100, false]],
  },
  {
    name: '내 기록은 최신 20개',
    async act(a, s) {
      for (let score = 1; score <= 21; score++) await a.submit(scored(s, score));
      const mine = await a.mine();
      return [mine.length, mine[0]!.record.score, mine.at(-1)!.record.score];
    },
    want: [20, 21, 2],
  },
  {
    name: '랭킹 자격: 일일 표준 판은 있고 연습 판은 없다',
    async act(a, s) {
      const daily = await a.submit({ ...s, record: { ...s.record, seedKind: 'daily', mode: 'standard' } });
      const practice = await a.submit({ ...s, record: { ...s.record, seedKind: 'practice', mode: 'standard' } });
      return [daily.ranked, practice.ranked];
    },
    want: [true, false],
  },
  { name: '아무도 오르지 않은 보드는 비어 있다', act: (a) => a.board('combat', 'nowhere', 'total'), want: [] },
];
