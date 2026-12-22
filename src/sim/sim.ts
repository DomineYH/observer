import { weatherResidual } from './ballistics';
import { deploy } from './deploy';
import { checkEnd } from './end';
import { updatePlatoon } from './enemy';
import { activityOf, applyId, updateIntel } from './intel';
import { displacementEnds, displacementStarts, holdReady } from './displacement';
import { expose, exposureTick, runArtilleryAct, runExposureAct } from './exposure';
import { makeFriendlies, makeTruck, updateFriendlies } from './friendly';
import { applyLase } from './laser';
import { runLossAct } from './losses';
import { isValid } from './inputs';
import { applyMove, applyReport, runPostAct, updatePost } from './post';
import { applyPrep } from './prep';
import { applyRadio, openProcedure, runAct, type Ctx } from './procedure';
import { takeDue } from './queue';
import { applyReadback, runCorrection } from './readback';
import { recordOf } from './record';
import { createStreams } from './rng';
import { hashState } from './stateHash';
import { updateVisibility } from './visibility';
import type { RadioEvent } from './radio';
import type { ImpactEvent, Mode, PostNote, Sim, SimInit, SimState, StepResult } from './types';

export const STEP_MS = 50;
const VIS_TICKS = 6;
// The demo's opening line of sight: 0.02 rad (20.4 mils) east of north, 22 mils down.
const INITIAL_AIM = { az: 204, el: -220 };

export function createSim(init: SimInit): Sim {
  if ((init.mode === 'combat') !== (init.combat !== undefined)) throw new Error('combat data goes with mode combat, and only with it');
  const rng = createStreams(init.seed);
  const limitTicks = Math.round(init.scenario.timeLimitS * 20); // 작전 시간 한도
  const state: SimState = {
    tick: 0,
    phase: 'prep',
    op: { ...init.scenario.plannedOp },
    knownOp: { ...init.scenario.plannedOp },
    picked: false,
    reportDue: false,
    post: { state: 'ready', move: null, departed: 0, until: 0, moves: 0 },
    posReport: null,
    compromised: -1,
    fire: null,
    signature: init.mode === 'combat' ? { points: 0, place: null } : null,
    artillery: null,
    battery: init.mode === 'combat' ? { firstShot: -1, until: -1 } : null,
    observerLost: false,
    clearTick: -1,
    endAt: -1,
    platoons: deploy(init.scenario, init.terrain, rng.scn),
    friendlies: [],
    truck: makeTruck(init.terrain.roads[init.scenario.supplyRoad]?.line),
    shells: [],
    shelledUntil: init.scenario.friends.map(() => 0),
    effects: [],
    targets: 0,
    mode: init.mode,
    combat: init.mode === 'combat' ? { lasesUsed: 0 } : null,
    trainingUsed: false, // set by a training switch after 작전 개시, or 작전 개시 in training
    score: 0,
    scoreLog: [],
    aim: { ...INITIAL_AIM },
    bino: false,
    lases: [],
    radio: { stage: 'off', lastTn: 1000 },
    missions: [],
    queue: [],
    rng,
  };
  state.friendlies = makeFriendlies(init.scenario.friends, rng.scn); // after the enemy's draws (demo order)
  // 증원: 실전 only, drawn second, so a seed's units and soldiers stand as in 훈련·표준
  const extra = init.mode === 'combat' ? init.scenario.reinforcements : [];
  state.platoons.push(...deploy({ ...init.scenario, units: extra }, init.terrain, rng.scn));
  const units = [...init.scenario.units, ...extra];

  // This step's events, stamped with the tick the step ends at.
  let out: (Omit<RadioEvent, 'tick'> | Omit<ImpactEvent, 'tick'> | ({ type: 'post' } & PostNote))[] = [];
  const ctx: Ctx = {
    fdc: rng.fdc,
    bal: rng.bal,
    exp: rng.exp,
    ai: rng.ai,
    frontY: init.scenario.frontY,
    mortarFrom: units.map((u) => (u.type === 'mortar' ? Math.round(u.fireFromS * 20) : 0)),
    terrain: init.terrain,
    battery: init.scenario.battery,
    guns: init.guns,
    residual: weatherResidual(init.weather, init.scenario.battery, init.scenario.fixedPoint),
    say: (utterance) => {
      out.push({ type: 'radio', utterance });
      if (utterance.speaker === 'observer' && init.combat) expose(state, ctx, init.combat.numbers.radioExposure); // 노출: every word
    },
    landed: (x, y, fuze) => out.push({ type: 'impact', x, y, fuze }),
    note: (n) => out.push({ type: 'post', ...n }),
    friends: init.scenario.friends,
    ...(init.combat ? { combat: init.combat.numbers } : {}),
  };

  return {
    state,
    step(inputs): StepResult {
      const before = { bino: state.bino, phase: state.phase };
      out = [];
      const accepted = inputs.map((input) => {
        if (!isValid(input) || state.phase === 'ended') return false; // unknown kind or malformed value, or over: ignored
        const a = input.a;
        if (a === 'mode') {
          const m = input.v![0] as Mode;
          if (m === state.mode || state.mode === 'combat') return false; // already in it, or 실전: no way in or out by input
          state.mode = m;
          if (m === 'training' && state.phase !== 'prep') state.trainingUsed = true; // sticky from 작전 개시 on
          return true;
        }
        if (a === 'call' || a === 'loc' || a === 'desc' || a === 'fire' || a === 'corr' || a === 'repeat' || a === 'eom' || a === 'shift') return applyRadio(state, ctx, a, input.v);
        if (a === 'readback') return applyReadback(state, ctx, input.v!);
        const v = input.v as readonly number[]; // every other kind carries integers only
        if (a === 'move') return applyMove(state, ctx, v);
        if (a === 'pos' || a === 'pos_skip') return applyReport(state, ctx, a, input.v as readonly number[] | undefined);
        if (a === 'cam') state.aim = { az: v[0]!, el: v[1]! };
        else if (a === 'bino') {
          if (v[0] === 1 && state.post.state === 'moving') return false; // 이동 중에는 육안만 (demo: setup allows it)
          state.bino = v[0] === 1;
        }
        else if (a === 'id') return applyId(state, init.terrain, init.weather, v); // sees last step's 보임
        else if (a === 'lase') {
          const c = state.combat; // 레이저 한도: 실전 only, never refilled
          if (state.post.state !== 'ready' || (c && c.lasesUsed >= init.combat!.numbers.laserLimit)) return false;
          if (!applyLase(state, init.terrain, rng.las, v)) return false; // so does the laser
          if (c) {
            c.lasesUsed++;
            expose(state, ctx, init.combat!.numbers.laserExposure);
          }
        }
        else if (a === 'pick' || a === 'start') {
          if (!applyPrep(state, init.terrain, init.scenario.plannedOp, a, v)) return false;
          if (a === 'start') {
            openProcedure(state);
            if (state.mode === 'training') state.trainingUsed = true; // in training at 작전 개시
          }
        }
        return true;
      });
      if (state.phase === 'live') {
        state.tick++; // 작전 준비: the clock stands still
        updatePost(state, ctx); // the post walks first: this tick's sight is from where it now stands
        for (let i = 0; i < state.platoons.length; i++) updatePlatoon(state, ctx, i);
        updateFriendlies(state, init.terrain, rng.ai, init.scenario.friends);
        state.effects = state.effects.filter((e) => state.tick - e.tick <= e.life);
        displacementEnds(state, ctx); // before the due acts: 진지 변환 끝 before the 사격준비 끝 it held
        // Due acts run before 보임 so a round landing now is seen now; no act reads this tick's 보임 or 적정.
        for (let act = takeDue(state); act; act = takeDue(state)) {
          if (act === 'move_readback' || act === 'pos_readback') runPostAct(state, ctx, act);
          else if (act === 'retaliation' || act === 'retaliation_muzzle' || act === 'end') runExposureAct(state, ctx, act);
          else if (act === 'shell' || act === 'shelling_note') runLossAct(state, ctx, act);
          else if (act === 'ranging' || act === 'barrage') runArtilleryAct(state, ctx, act);
          else if (act === 'mto_correction') runCorrection(state, ctx);
          else if (act !== 'ready' || !holdReady(state)) runAct(state, ctx, act);
        }
        displacementStarts(state, ctx); // after them: a fire that just ended lets it start this tick
        // Every 0.3 s, and at once when the binoculars change or the operation starts; new effects always.
        const all = state.tick % VIS_TICKS === 0 || state.bino !== before.bino || before.phase === 'prep';
        updateVisibility(state, init.terrain, init.weather, all);
        updateIntel(state, init.weather);
        exposureTick(state, ctx); // every 5 s: does the enemy see the post?
        for (const p of state.platoons) p.activity = activityOf(p, state.tick);
        checkEnd(state, limitTicks); // last (demo order)
      }
      return { events: out.map((e) => ({ ...e, tick: state.tick })), accepted };
    },
    record: () => recordOf(state, init),
    hash: () => hashState(state),
  };
}
