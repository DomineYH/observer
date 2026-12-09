import { describe, expect, test } from 'vitest';
import { goldenFiles, readGolden } from '../../tests/golden/golden';
import { landOf } from '../../tests/golden/land';
import { replayRecord } from './index';

// Whether each golden stands ended after its last tick, measured on the M6 snapshot (#266, OQ-1): only the two 40분
// 한도 games and the 문경 play end; the others are scripts that stop at 임무끝.
const ENDED: readonly [file: string, ended: boolean][] = [
  ['0-empty.json', false],
  ['1-grid-eom.json', false],
  ['2-polar-move.json', false],
  ['3-time-limit.json', true],
  ['4-desktop-play.json', true],
  ['5-real-laser-move.json', false],
  ['6-real-play.json', true],
  ['7-apc-grid-eom.json', false],
  ['8-combat.json', false],
  ['guns-k9.json', false],
];

describe('해시 없는 재생', () => {
  test('해시 없는 재생: 골든 목록이 표와 같다', () => {
    expect(goldenFiles()).toEqual(ENDED.map(([file]) => file));
  });

  // golden.test.ts proves the file's record is replay()'s, so the hashed replay is not run again here.
  test.each(ENDED)('해시 없는 재생: %s의 판 기록·무시된 입력·판 종료', async (file, ended) => {
    const { replay: data, record } = readGolden(file);
    const { terrain, scenario, guns, combat } = await landOf(data);
    expect(replayRecord(data, terrain, scenario, guns, combat)).toEqual({ record, ignored: 0, ended });
  }, 30000); // terrain and a replay of up to 48 000 ticks (~5 s alone on 문경)

  test('해시 없는 재생: 끝난 판 뒤의 틱은 재생하지 않는다', async () => {
    const { replay: data } = readGolden('3-time-limit.json');
    const { terrain, scenario, guns } = await landOf(data);
    expect(() => replayRecord({ ...data, totalTicks: data.totalTicks + 1 }, terrain, scenario, guns)).toThrow(
      'replay: the game ended at tick 48000, before totalTicks 48001',
    );
  }, 30000);
});
