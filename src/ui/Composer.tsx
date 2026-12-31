// 입력기 (demo lines 905–1044): the form for the transmission the 교신 단계 takes, and the sentence it will send; after
// 임무끝 the 전이사격 form beside it.
import { useEffect, useState, type ReactNode } from 'react';
import type { Control, Flag, FuzeRequest, GridRef, Input, Lase, Mode, RadioStage, ReadonlySimState, Warning } from '@sim';
import { gridOf } from '@render/mapView';
import { RADIO_GRAMMAR } from '@content/radio/grammar';
import { callDraft, defaultTarget, descDraft, FIRE, fireKey, locDraft, polarDraft, shiftOptions, targetLabel, targetOptions, type Draft } from './radio/drafts';
import type { Fill } from './radio/matching';
import type { RadioNames } from './radio/sentence';
import { prefillDirection, type suggestion } from './correction';
import { CorrectionForm, Preview } from './CorrectionForm';
import { waitClock } from './clock';
import { casualtyNote } from './effect';
import { EffectForm } from './EffectForm';
import { offered } from './openForms';
import { PositionForm } from './PositionForm';
import { LOCATION_HINT, postStatus, staleKnown } from './post';
import { ShiftForm } from './ShiftForm';
import { ignoreShortcut } from './shortcut';
import { useSpokenSend } from './talk';

const W = RADIO_GRAMMAR.tables;
const FUZE_LABEL: Record<FuzeRequest, string> = { none: '신관 요청 없음', quick: W.fuze.quick.text, vt: W.fuze.vt.text };
const CONTROL_LABEL: Record<Control, string> = { ready: '준비되는 대로', amc: '지명사' };
const ROUNDS = [1, 2, 3, 4, 5];
const keys = <K extends string>(o: Record<K, unknown>) => Object.keys(o) as K[];
const GRID_FIELD = /^\d{4}$/;
const AZ_FIELD = /^\d{1,4}$/;
const DIST_FIELD = /^\d{3,5}$/;
const four = (n: number) => String(n).padStart(4, '0');

/** What a lase fills in: 방위각 · 거리 for 극좌표, and the measured point's grid (used in training). */
const filled = (az: number, range: NonNullable<Lase['range']>, g: GridRef) => {
  const at = gridOf(g, range);
  return { polar: { az: four(Math.round(az / 10) % 6400), dist: String(range.dist) }, grid: { e: four(at.e), n: four(at.n) } };
};

interface Props {
  stage: RadioStage;
  live: boolean;
  platoons: Parameters<typeof targetOptions>[0];
  names: RadioNames;
  grid: GridRef;
  mode: Mode;
  send: (input: Input) => void;
  /** The simulation's state, read for the current mission. */
  state: Pick<ReadonlySimState, 'missions' | 'op' | 'aim' | 'platoons' | 'post' | 'reportDue' | 'tick' | 'knownOp'> & Partial<Pick<ReadonlySimState, 'battery'>>;
  /** The map's last point (좌표자 or 관측소 후보): what the location grid and the 위치 보고 start from (demo 942, 958–959). */
  pin?: { e: number; n: number } | null;
  /** The last lase that met something: it fills 극좌표, and in training the grid too (demo 958–966). */
  lastHit?: Lase;
  /** 탄착 편의 and the 수정값 제안 for the round that landed: held above this component, so a rebuild brings them back. */
  help?: ReturnType<typeof suggestion> | null;
  /** 사격요구에 입력 · 위치 보고에 입력: a new object each press fills the form open at that moment (demo 1420–1421). */
  transfer?: { e: number; n: number } | null;
  /** 눌러서 말하기 단추와 한 줄, while 음성 입력 is on. */
  talk?: ReactNode;
  /** What was just said, as the open form's values: a new object each time fills that form whole (#180 Q1). */
  spoken?: Fill | null;
  /** 튜토리얼 강조 앵커 부착 여부 (#236). */
  tutorial?: boolean;
}

/** Holds each form's fields from their start: `composerKey` remounts it whenever the demo rebuilds the form. */
export function Composer({ stage, live, platoons, names, grid: gridRef, mode, send, state, pin, lastHit, help, transfer, talk, spoken = null, tutorial }: Props) {
  const [warning, setWarning] = useState<Warning>('adjust');
  const fill = lastHit?.range ? filled(lastHit.az, lastHit.range, gridRef) : undefined;
  const [method, setMethod] = useState<'grid' | 'polar'>('grid');
  // 표적위치 opens on the lase in training, else on the map's last point (demo 958–959).
  const [grid, setGrid] = useState(() => (fill && mode === 'training' ? fill.grid : pin ? { e: four(pin.e), n: four(pin.n) } : { e: '', n: '' }));
  const [polar, setPolar] = useState(fill?.polar ?? { az: '', dist: '' });
  const [lastTransfer, setLastTransfer] = useState(transfer);
  if (transfer !== lastTransfer) {
    setLastTransfer(transfer);
    if (transfer && stage === 'loc') setGrid({ e: four(transfer.e), n: four(transfer.n) });
  }
  const [lastSpoken, setLastSpoken] = useState<Fill | null>(null);
  if (spoken !== lastSpoken) {
    setLastSpoken(spoken);
    if (spoken?.form === 'call') setWarning(spoken.warning);
    if (spoken?.form === 'loc') {
      setMethod(spoken.method);
      if (spoken.method === 'grid') setGrid({ e: spoken.e, n: spoken.n });
      else setPolar({ az: spoken.az, dist: spoken.dist });
    }
  }
  // The lists are made when the form is built, as is its start (demo 952, 967–972).
  const [options] = useState(() => targetOptions(platoons));
  const [toShift] = useState(() => shiftOptions(state.platoons));
  const [target, setTarget] = useState(() => JSON.stringify(defaultTarget(state.platoons, state.missions.at(-1)?.aim ?? null))); // an option's JSON
  const [rounds, setRounds] = useState(3);
  const [fuzeRequest, setFuze] = useState<FuzeRequest>('none');
  const [control, setControl] = useState<Control>('ready');
  const [dangerClose, setDangerClose] = useState<Flag>(0);
  // 표적성질 said: every field of the form, what was not said at its first value. Only a choice the form lists is taken.
  const [lastDesc, setLastDesc] = useState<Fill | null>(null);
  if (spoken !== lastDesc) {
    setLastDesc(spoken);
    if (spoken?.form === 'desc' && options.some((t) => JSON.stringify(t) === JSON.stringify(spoken.values.target))) {
      setTarget(JSON.stringify(spoken.values.target));
      setRounds(spoken.values.rounds);
      setFuze(spoken.values.fuzeRequest);
      setControl(spoken.values.control);
      setDangerClose(spoken.values.dangerClose);
    }
  }

  const mission = state.missions.at(-1);
  const { ready, reporting, callable, amc, held } = offered(stage, state);
  // 실전의 임무 중 관측소 이동: while the post walks no 수정 and no 재효력사 goes (the simulation refuses them).
  const walking = state.post.state === 'moving';
  // 실전의 포대 진지 변환 (#183 Q5): until it is over no 사격준비 끝 comes; the screen says how long that is. The battery's
  // own state: the length is the simulation's (진지 변환 시간 × 배율).
  const displacing = state.battery && state.battery.until >= 0 ? state.battery.until - state.tick : null;
  useEffect(() => {
    if (!amc || held) return;
    const down = (e: KeyboardEvent) => {
      const input = !ignoreShortcut(e) && fireKey(e.key);
      if (input && !e.repeat) send(input);
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [amc, held, send]);

  const chosen = options.find((t) => JSON.stringify(t) === target)!;
  let draft: Draft | null = null;
  if (callable) draft = callDraft(warning);
  else if (stage === 'loc' && method === 'grid' && GRID_FIELD.test(grid.e) && GRID_FIELD.test(grid.n)) draft = locDraft(Number(grid.e), Number(grid.n));
  else if (stage === 'loc' && method === 'polar' && AZ_FIELD.test(polar.az) && Number(polar.az) < 6400 && DIST_FIELD.test(polar.dist)) {
    const d = Number(polar.dist);
    if (d >= 100 && d <= 15000) draft = polarDraft(Number(polar.az), d);
  }
  else if (stage === 'desc') draft = descDraft({ rounds, fuzeRequest, control, dangerClose, target: chosen });
  const sendRef = useSpokenSend(spoken?.form === 'call' || spoken?.form === 'loc' || spoken?.form === 'desc' ? spoken : null, () => draft && send(draft.input));

  return (
    <>
      <section aria-label="입력기" data-tutorial={tutorial ? 'composer' : undefined}>
        {talk}
        {displacing !== null && <p role="status">포대 진지 변환 중 · 사격준비 끝까지 약 {waitClock(displacing)}</p>}
        {stage === 'off' && live && <p>기러기 통신 점검 대기…</p>}
        {stage === 'wait' && <p role="status">송신 접수됨 · 기러기 응답 대기…</p>}
        {stage === 'idle' && !ready && (
          <p>
            {postStatus(state)}. {state.post.state === 'moving' ? '이동 중에는 쌍안경·레이저·사격요구를 쓸 수 없습니다.' : '설치가 끝나야 레이저와 사격요구를 씁니다.'}
          </p>
        )}
        {reporting && <PositionForm op={state.op} grid={gridRef} names={names} mode={mode} send={send} pin={pin} transfer={transfer} spoken={spoken} tutorial={tutorial} />}
        {stage === 'ready' && !amc && <p>사격준비 끝.</p>}
        {held && (amc || stage === 'adjust' || stage === 'effect') && <p role="status">복창을 먼저 보내십시오</p>}
        {walking && (stage === 'adjust' || stage === 'effect') && <p role="status">이동 중에는 수정을 보낼 수 없습니다</p>}
        {amc && (
          <button type="button" data-tutorial={tutorial ? 'fire-btn' : undefined} disabled={held} onClick={() => !held && send(FIRE)}>
            준비 쏴 <kbd>F</kbd>
          </button>
        )}
        {stage === 'flight' && <p>탄착을 관측하십시오.</p>}
        {stage === 'effect' && <p>효과를 관측하십시오.</p>}
        {stage === 'effect' && mode === 'training' && casualtyNote(state) && <p>{casualtyNote(state)}</p>}
        {stage === 'effect' && mission && (
          <EffectForm state={state} mission={mission} prefill={prefillDirection({ mode, aim: state.aim })} names={names} mode={mode} send={send} held={held} walking={walking} spoken={spoken} />
        )}
        {stage === 'adjust' && mission && (
          <CorrectionForm
            sent={mission.direction}
            dangerClose={mission.dangerClose}
            help={mode === 'training' ? (help ?? null) : null}
            prefill={prefillDirection({ mode, aim: state.aim })}
            names={names}
            mode={mode}
            send={send}
            held={held || walking}
            spoken={spoken}
          />
        )}
        {callable && (
          <label>
            경고명령{' '}
            <select value={warning} onChange={(e) => setWarning(e.target.value as Warning)}>
              {keys(W.warning).map((w) => (
                <option key={w} value={w}>
                  {W.warning[w].text}
                </option>
              ))}
            </select>
          </label>
        )}
        {stage === 'loc' && (
          <>
            표적위치{' '}
            {(['grid', 'polar'] as const).map((m) => (
              <label key={m}>
                <input type="radio" name="loc-method" checked={method === m} onChange={() => setMethod(m)} /> {m === 'grid' ? '좌표' : '극좌표'}
              </label>
            ))}{' '}
            {method === 'grid'
              ? (['e', 'n'] as const).map((k) => (
                  <label key={k}>
                    {k === 'e' ? '동' : '북'}{' '}
                    <input inputMode="numeric" maxLength={4} size={4} value={grid[k]} onChange={(ev) => setGrid({ ...grid, [k]: ev.target.value })} />
                  </label>
                ))
              : (
                  <>
                    <label>
                      방위각{' '}
                      <input aria-label="방위각" inputMode="numeric" maxLength={4} size={4} value={polar.az} onChange={(ev) => setPolar({ ...polar, az: ev.target.value })} />
                    </label>{' '}
                    <label>
                      거리(m){' '}
                      <input aria-label="거리" inputMode="numeric" maxLength={5} size={5} value={polar.dist} onChange={(ev) => setPolar({ ...polar, dist: ev.target.value })} />
                    </label>
                  </>
                )}
          </>
        )}
        {stage === 'desc' && (
          <>
            <label>
              표적성질{' '}
              <select value={JSON.stringify(chosen)} onChange={(e) => setTarget(e.target.value)}>
                {options.map((t) => (
                  <option key={JSON.stringify(t)} value={JSON.stringify(t)}>
                    {targetLabel(t)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              발수{' '}
              <select value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
                {ROUNDS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label>
              신관{' '}
              <select value={fuzeRequest} onChange={(e) => setFuze(e.target.value as FuzeRequest)}>
                {keys(FUZE_LABEL).map((f) => (
                  <option key={f} value={f}>
                    {FUZE_LABEL[f]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              통제{' '}
              <select value={control} onChange={(e) => setControl(e.target.value as Control)}>
                {keys(CONTROL_LABEL).map((c) => (
                  <option key={c} value={c}>
                    {CONTROL_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input type="checkbox" checked={dangerClose === 1} onChange={(e) => setDangerClose(e.target.checked ? 1 : 0)} /> 위험근접
            </label>
          </>
        )}
        {stage === 'loc' && <p>{LOCATION_HINT[mode]}</p>}
        {stage === 'loc' && method === 'polar' && staleKnown(state) && (
          <p>기러기는 관측소 위치를 다른 지점으로 알고 있습니다. 극좌표로 보낸 표적 위치가 어긋납니다.</p>
        )}
        {(callable || stage === 'loc' || stage === 'desc') && (
          <Preview draft={draft} empty={stage === 'loc' && method === 'polar' ? '방위각(밀)과 거리(m)를 입력' : '동·북 네 자리씩'} names={names} mode={mode} send={send} sendRef={sendRef} />
        )}
      </section>
      {callable && mission?.mto && (
        <ShiftForm targetNumber={mission.mto.targetNumber} options={toShift} prefill={prefillDirection({ mode, aim: state.aim })} names={names} mode={mode} send={send} spoken={spoken} />
      )}
    </>
  );
}
