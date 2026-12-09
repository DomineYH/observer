// 작전 준비 (F-22, demo lines 922–936): the 판 정보 카드 (seed, scenario, gun, mode and weather), the briefing, the 관측소 후보 and 작전 개시.
// After the start, one line on the occupied post until the 위치 보고 slice brings its form.
// The 지형 자료's 자료 출처 lines close the prep screen; the mock land has none, so its screen is unchanged.
import type { Input, Mode, Point, ReadonlySimState, Scenario, SeedKind, TerrainData, Weather } from '@sim';
import type { WeatherPreset } from '@adapters/index';
import type { Briefing } from '@content/placement';
import { gridOf, underCanopy } from '@render/mapView';
import { CALLSIGN_NOTE_ID } from './CallsignForm';
import { gunChoices, InfoCard, type ScenarioChoice } from './InfoCard';
import { startInput } from './prep';
import { gridLabel } from './radio/readings';

export type PrepState = Pick<ReadonlySimState, 'phase' | 'op' | 'picked' | 'reportDue'>;

export interface PrepPanelProps {
  state: PrepState;
  scenario: Scenario;
  briefing: Briefing; // the chosen 배치's 작전 준비 글
  terrain: TerrainData; // its 방안 기준 labels grids; its forest marks a candidate under the canopy
  seed: number;
  seedKind: SeedKind;
  weather: Weather;
  send: (input: Input) => void;
  /** Inputs sent and not yet stepped. */
  queued: readonly Input[];
  /** The simulation's live state, read when 작전 개시 is pressed. */
  live: Pick<ReadonlySimState, 'op'>;
  /** The practice seed's preset in use (null for a daily seed), and choosing another one (F-30). */
  preset: WeatherPreset | null;
  onPreset: (p: WeatherPreset) => void;
  /** The 배치 on this build's 전장, for the card's 시나리오 고르기. */
  scenarios: readonly ScenarioChoice[];
  /** The mode in use, and choosing one in the 판 정보 카드 (#142). */
  mode: Mode;
  onMode: (m: Mode) => void;
  /** The gun in use, and choosing another one in a practice game (#147). */
  gun: string;
  onGun: (id: string) => void;
  /** 튜토리얼 판에서는 판 정보 카드의 전환 선택기를 숨긴다 (#235). */
  tutorial?: boolean;
}

/** The 머리띠 메뉴's short 기상 (demo 349): visibility and wind. */
export function weatherChip(w: Weather): string {
  return `시정 ${(w.visibilityM / 1000).toFixed(1)}km·바람 ${w.windFromDeg}° ${(w.windSpeedTenthMs / 10).toFixed(1)}m/s`;
}

/** The 작전 개시 button's press: the post comes from the live state (and a queued pick), never the rendered `state`. */
export function pressStart({ live, queued, send }: Pick<PrepPanelProps, 'state' | 'live' | 'queued' | 'send'>): void {
  send(startInput(live, queued));
}

export function PrepPanel({ state, scenario, briefing, terrain, seed, seedKind, weather, send, queued, live, preset, onPreset, scenarios, mode, onMode, gun, onGun, tutorial }: PrepPanelProps) {
  const grid = terrain.grid;
  const at = (p: Point) => gridLabel(grid.letters, gridOf(grid, p));
  if (state.phase !== 'prep')
    return (
      <section aria-label="작전 준비">
        <p>
          작전 개시 — {at(state.op)} 점령.{state.phase === 'live' && state.reportDue && ' 계획과 다른 위치이므로 기러기에게 위치를 보고하십시오.'}
        </p>
      </section>
    );
  return (
    <section aria-label="작전 준비">
      <InfoCard seed={seed} seedKind={seedKind} weather={weather} preset={preset} onPreset={onPreset} scenario={briefing.name} scenarios={scenarios} mode={mode} onMode={onMode} gun={gun} guns={gunChoices(scenario)} onGun={onGun} tutorial={tutorial} />
      <p id={CALLSIGN_NOTE_ID}>호출부호는 이 브라우저에 묶입니다. 브라우저 데이터를 지우거나 다른 기기를 쓰면 호출부호와 기록을 되찾을 수 없습니다.</p>
      <h2>작전 준비 — 관측소 선정</h2>
      <p>
        <b>적정(첩보)</b> {briefing.enemy}
      </p>
      <p>
        <b>첩보 지점</b> (지도 주황 원)
      </p>
      <ul>
        {scenario.nais.map((a, i) => (
          <li key={i}>
            NAI {i + 1} {briefing.nais[i]} (신뢰도 {briefing.conf[a.conf]})
          </li>
        ))}
      </ul>
      <p>
        <b>예상 접근로</b> (지도 붉은 점선){' '}
        {scenario.intelRoutes.map((r) => `${briefing.routes[r.route]}(가능성 ${briefing.conf[r.conf]})`).join(', ')}
      </p>
      <p>
        <b>임무</b> {briefing.mission}
      </p>
      <p>
        <b>주의</b> {briefing.caution} 계획된 관측소 {briefing.plannedOp} {at(scenario.plannedOp)}.
        {scenario.reserveOps?.length ? ` 예비 관측소 ${scenario.reserveOps.map((p, i) => `예비 ${i + 1} ${at(p)}`).join(', ')}.` : ''}
      </p>
      <p>
        {state.picked
          ? `관측소 후보: ${at(state.op)}${underCanopy(terrain, state.op.x, state.op.y) ? ' · 숲 속 — 시야 가림' : ''}`
          : // ponytail: the particle is fixed as 를; both M2 배치 name the post "1번 고지". Pick by 받침 when a name ends in a consonant.
            `지도를 눌러 관측소 후보를 고르십시오. 고르지 않으면 계획된 ${briefing.plannedOp}를 점령합니다.`}
      </p>
      <button type="button" data-tutorial={tutorial ? 'start-btn' : undefined} onClick={() => pressStart({ state, live, queued, send })}>
        관측소 점령 · 작전 개시
      </button>
      {terrain.credits.map((c) => (
        <p key={c}>
          <small>{c}</small>
        </p>
      ))}
    </section>
  );
}
