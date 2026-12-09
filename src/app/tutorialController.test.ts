// #243: the 튜토리얼 3단계 `적 보병` 링 must sit where a press identifies the platoon, on each 전장's own 지형, and must
// not be drawn while nobody of the platoon is seen.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { TerrainData } from '@sim';
import { generateTerrain } from '@adapters/mock/terrain';
import { unpackTerrain } from '@adapters/terrainFile/unpack';
import { tutorialOf } from '@content/tutorial';
import { angleAt, eyeAt, focalOf, MIL } from '@render/projection';
import { resolveHighlight } from '@ui/tutorialOverlay';
import { createTutorialController } from './tutorialController';

const FIELDS = ['mungyeong', 'mock'] as const;
const VIEW = { x: 0, y: 0, w: 480, h: 270 }; // the 쌍안경 view's 480 × 270 buffer, one CSS pixel each
const TARGET = { kind: 'view-point', at: 'target' } as const;

const terrains = new Map<string, Promise<TerrainData>>();
const terrainOf = (field: string, seed: number) => {
  if (!terrains.has(field))
    terrains.set(field, Promise.resolve(field === 'mock' ? generateTerrain(seed) : unpackTerrain(new Uint8Array(readFileSync(`src/adapters/realTerrain/${field}/terrain.bin`)))));
  return terrains.get(field)!;
};

/** A 튜토리얼 판 at 3단계 with the 쌍안경 on, and the player's view of the `적 보병` ring. */
async function stepThree(field: string) {
  const setup = tutorialOf(field);
  const terrain = await terrainOf(field, setup.seed);
  const tut = createTutorialController({ isTutorial: true, setup, storage: null, isNarrow: () => false, notify: () => {}, onAutoPause: () => {}, onExit: () => {} });
  const { sim, session } = tut.restart(terrain, 0)!.game;
  const op = setup.placement.scenario.plannedOp;
  for (const input of [{ a: 'pick', v: [op.x, op.y] }, { a: 'start', v: [op.x, op.y] }, { a: 'bino', v: [1] }] as const) {
    session.send(input);
    session.step();
  }
  tut.sync(sim.state, session.log, false);
  expect(tut.view).toMatchObject({ step: 'identify-target', target: TARGET });
  const eye = eyeAt(terrain, sim.state.op);
  const seen = () => sim.state.platoons[0]!.members.some((m) => m.vis);
  /** The ring as the overlay resolves it, the view turned (and pitched) onto the ring's point, `turn` mils more aside. */
  const ring = (turn = 0) => {
    const world = tut.targetWorld(sim.state)!;
    const at = eyeAt(terrain, world);
    const fwd = Math.hypot(at.x - eye.x, at.y - eye.y);
    const h = ((((Math.atan2(at.x - eye.x, at.y - eye.y) * MIL + turn) % 6400) + 6400) % 6400);
    const focal = focalOf(VIEW.w, true);
    const geom = { eye, h, focal, cx: VIEW.w / 2, hor: VIEW.h / 2 - ((eye.z - at.z) / fwd) * focal };
    const highlight = resolveHighlight(TARGET, {
      domRect: () => null,
      mapCanvasRect: null,
      viewCanvasRect: VIEW,
      terrain,
      mapView: null,
      viewShown: { geom, w: VIEW.w },
      plannedOp: op,
      targetWorld: world,
      lastImpactWorld: null,
    });
    return { highlight, geom };
  };
  /** Presses the resolved circle's centre; whether 식별 took it. */
  const press = (r: ReturnType<typeof ring>) => {
    if (r.highlight.kind !== 'circle') throw new Error(`tick ${sim.state.tick}: ${r.highlight.kind}, not a circle`);
    const { az, el } = angleAt(r.geom, 1, r.highlight.cx, r.highlight.cy);
    const n = session.log.length;
    session.send({ a: 'id', v: [az, el] });
    session.step();
    return session.log.length > n;
  };
  return { sim, session, seen, ring, press };
}

for (const field of FIELDS) {
  test(`튜토리얼 3단계(${field}): 적 보병 링 가운데를 누르면 표적이 식별된다`, async () => {
    const g = await stepThree(field);
    // Through 3단계 as the player looks around: every press at the ring while some soldier is in sight is taken.
    const missed: number[] = [];
    let pressed = 0;
    for (let k = 0; k < 3000; k++) {
      g.session.step();
      if (k % 100 || !g.seen()) continue;
      pressed++;
      if (!g.press(g.ring())) missed.push(g.sim.state.tick);
    }
    expect(pressed).toBeGreaterThan(20);
    expect(missed, 'ticks where the ring centre identified nothing').toEqual([]);
  }, 30_000);

  test(`튜토리얼 3단계(${field}): 아무도 안 보이면 링 대신 방향만, 다시 보이면 누를 수 있는 링`, async () => {
    const g = await stepThree(field);
    const until = (done: () => boolean) => {
      for (let k = 0; k < 20_000 && !done(); k++) g.session.step();
      if (!done()) throw new Error('not reached');
    };
    until(g.seen);
    until(() => !g.seen()); // the whole platoon out of sight, nothing pressed so far
    expect(g.ring().highlight.kind, `tick ${g.sim.state.tick}`).toBe('none');
    expect(g.ring(1600).highlight).toMatchObject({ kind: 'arrow', dir: 'left' }); // turned away: still shown the way
    until(g.seen);
    expect(g.ring().highlight.kind, `tick ${g.sim.state.tick}`).toBe('circle');
    expect(g.press(g.ring())).toBe(true);
  }, 30_000);
}
