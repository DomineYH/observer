// #243: the 튜토리얼 3단계 `적 보병` 링 must sit where a press identifies the platoon, on each 전장's own 지형.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { generateTerrain } from '@adapters/mock/terrain';
import { unpackTerrain } from '@adapters/terrainFile/unpack';
import { tutorialOf } from '@content/tutorial';
import { angleAt, eyeAt, focalOf, MIL, project } from '@render/projection';
import { createTutorialController } from './tutorialController';

for (const field of ['mungyeong', 'mock'] as const) {
  test(`튜토리얼 3단계(${field}): 적 보병 링 가운데를 누르면 표적이 식별된다`, async () => {
    const setup = tutorialOf(field);
    const terrain = field === 'mock' ? generateTerrain(setup.seed) : await unpackTerrain(new Uint8Array(readFileSync(`src/adapters/realTerrain/${field}/terrain.bin`)));
    const tut = createTutorialController({ isTutorial: true, setup, storage: null, isNarrow: () => false, notify: () => {}, onAutoPause: () => {}, onExit: () => {} });
    const { sim, session } = tut.restart(terrain, 0)!.game;
    const op = setup.placement.scenario.plannedOp;
    for (const input of [{ a: 'pick', v: [op.x, op.y] }, { a: 'start', v: [op.x, op.y] }, { a: 'bino', v: [1] }] as const) {
      session.send(input);
      session.step();
    }
    tut.sync(sim.state, session.log, false);
    expect(tut.view).toMatchObject({ step: 'identify-target', target: { kind: 'view-point', at: 'target' } });

    // Through 3단계 as the player looks around, the ring as the overlay draws it, the 쌍안경 view turned onto it, its
    // centre pressed: every press while some soldier is in sight must be taken (식별 is accepted only when it finds one).
    const eye = eyeAt(terrain, sim.state.op);
    const missed: number[] = [];
    let pressed = 0;
    for (let k = 0; k < 3000; k++) {
      session.step();
      if (k % 100 || !sim.state.platoons[0]!.members.some((m) => m.vis)) continue;
      const world = tut.targetWorld(sim.state)!;
      const h = (((Math.atan2(world.x - eye.x, world.y - eye.y) * MIL) % 6400) + 6400) % 6400;
      const geom = { eye, h, focal: focalOf(480, true), cx: 240, hor: 135 };
      const ring = project(geom, eyeAt(terrain, world))!;
      const { az, el } = angleAt(geom, 1, ring.sx, ring.sy);
      const n = session.log.length;
      session.send({ a: 'id', v: [az, el] });
      session.step();
      pressed++;
      if (session.log.length === n) missed.push(sim.state.tick);
    }
    expect(pressed).toBeGreaterThan(20);
    expect(missed, 'ticks where the ring centre identified nothing').toEqual([]);
  }, 30_000);
}
