// 조립 지점: reads the environment, builds the simulation, owns the frame loop and hands panels read-only state.
import { StrictMode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { underCanopy, validateReplay, type Mode, type ReplayData } from '@sim';
import type { StoredRun } from '@adapters/index';
import { mockAccount } from '@adapters/mock/account';
import { mockArchive } from '@adapters/mock/records';
import { silentVoice } from '@adapters/mock/voice';
import { webSpeech } from '@adapters/webSpeech';
import { COMBAT } from '@content/combat';
import { BASE_GUNS } from '@content/guns';
import { PLACEMENTS } from '@content/lookup';
import { tutorialOf } from '@content/tutorial';
import { FULL_VIEW, gridOf, type MapView, type Pin } from '@render/mapView';
import { DEFAULT_QUALITY, type Quality, type ViewGeometry } from '@render/projection';
import { terrainColours } from '@render/shade';
import { Composer } from '@ui/Composer';
import { deviation, suggestion } from '@ui/correction';
import { MapPanel } from '@ui/MapPanel';
import { ObservationView } from '@ui/ObservationView';
import { PrepPanel, weatherChip } from '@ui/PrepPanel';
import { QuickRef } from '@ui/QuickRef';
import { RadioLog, type LogLine } from '@ui/RadioLog';
import { ReadbackBox } from '@ui/ReadbackBox';
import { openForms } from '@ui/openForms';
import { shiftOptions, targetOptions } from '@ui/radio/drafts';
import type { Fill } from '@ui/radio/matching';
import { owedOf, SHOWN_MS } from '@ui/readback';
import { webAudio } from '@ui/audio';
import { createSound } from '@ui/sound';
import { SoundToggles } from '@ui/SoundToggles';
import { createTalk } from '@ui/talk';
import { TalkBar } from '@ui/TalkBar';
import { createVoiceSetting } from '@ui/voiceSetting';
import { TargetList } from '@ui/TargetList';
import { TickCounter } from '@ui/TickCounter';
import { HeadBand, ModeSwitch, pauseCovers, QualityPicker, type Speed } from '@ui/HeadBand';
import { LowerTabs, type Tab } from '@ui/LowerTabs';
import { Debrief, type DebriefSaved } from '@ui/Debrief';
import { CallsignForm } from '@ui/CallsignForm';
import { RankingDialog } from '@ui/Ranking';
import { TutorialBar } from '@ui/TutorialBar';
import { TutorialEntry } from '@ui/TutorialEntry';
import { TutorialOverlay } from '@ui/TutorialOverlay';
import { moveStarted, postNote, reportError, SKIPPED } from '@ui/post';
import { battlefieldOf, loadTerrain, selectBackend, voiceCreditsOf, voiceInputOf } from './backend';
import { bootScreen } from './boot';
import type { WeatherPreset } from '@adapters/index';
import { mockWeather } from '@adapters/mock/weather';
import { newGame, regunned, remade, type Game } from './game';
import { startLoop, stretchOf, timescaleOf } from './loop';
import { prepLimit } from './prepLimit';
import { submissionOf } from './records';
import { chooseSeed, dailyCandidates, dailyScenario, dailySeed, kstDate, placementFor } from './seed';
import { advanceTutorial, createTutorialProgress, type TutorialProgress, type TutorialUiState, type TutorialView } from './tutorial';
import {
  createTutorialResetState,
  isTutorialSearch,
  markTutorialCompleted,
  markTutorialDismissed,
  shouldLiftTutorialAutoPause,
  tutorialEntryState,
  tutorialGameInit,
  tutorialStartHref,
  type KeyValueStorage,
  type TutorialEntryState,
} from './tutorialStore';
import './app.css';

const backend = selectBackend(import.meta.env.VITE_OBSERVER_BACKEND);
const field = battlefieldOf(backend);
const isTutorial = isTutorialSearch(location.search);
const tutorialSetup = isTutorial ? tutorialOf(field) : null;

// The only clock read: today's KST date picks the daily seed unless the address names a practice seed, and the 랭킹 창's board.
const now = Date.now();
const chosen = chooseSeed(location.search, now);
const seed = tutorialSetup ? tutorialSetup.seed : chosen.seed;
const seedKind = tutorialSetup ? ('practice' as const) : chosen.seedKind;
const kst = kstDate(now);
const today = dailySeed(kst.y, kst.m, kst.d);
// On real: the 받는 중 line until the 지형 자료 is in; a refusal shows the 오류 화면 and stops here (no game, no mock land).
const terrain = await loadTerrain(backend, seed, bootScreen(document.getElementById('root')!));
// The 배치: tutorial setup when ?tutorial=1, else a daily seed's 일일 시나리오 or the practice seed's `?scenario=`.
const { scenario, briefing } = tutorialSetup ? tutorialSetup.placement : placementFor(location.search, seed, seedKind, field, PLACEMENTS);
// The 랭킹 창 opens on today's 일일 시나리오 and offers today's 일일 후보, whatever this game's seed.
const candidates = dailyCandidates(today, field, PLACEMENTS);
const todays = dailyScenario(today, field, PLACEMENTS).scenario.id;
const scenarios = PLACEMENTS.filter((p) => p.terrain.id === field).map((p) => ({ id: p.scenario.id, name: p.briefing.name, blurb: p.briefing.blurb }));
// A practice seed starts in clear weather and may change it during 작전 준비; a daily seed's weather comes with the seed.
let preset: WeatherPreset | null = !isTutorial && seedKind === 'practice' ? 'clear' : null;
// Replaced as a whole on a weather change: read `game` at use, never keep its sim or session.
let games = 0; // a new game remounts the panels that keep their own state from the game they started with
let game = newGame(
  tutorialSetup
    ? tutorialGameInit(tutorialSetup, terrain)
    : {
        seed,
        seedKind,
        scenario,
        guns: BASE_GUNS,
        weather: await mockWeather.load(seed, seedKind, preset ?? undefined),
        mode: 'training', // a new game opens in 훈련 at ×2 (demo 399), so a daily game is ranked only if 표준 is pressed first
        terrain,
      },
);

const PUBLISH_MS = 100; // panels read state at a low rate
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
// 배속 and 일시정지: how fast the loop steps, never an input (spec: not recorded). A new object on each change.
let pace: { speed: Speed; paused: boolean } = { speed: tutorialSetup ? tutorialSetup.initialSpeed : 2, paused: false };
let autoPausedByTutorial = false;
const setPace = (p: Partial<typeof pace>) => {
  if (p.paused === false) autoPausedByTutorial = false;
  pace = { ...pace, ...p };
  listeners.forEach((l) => l());
};
const send = (input: Parameters<typeof game.session.send>[0]) => {
  game.session.send(input);
  if (isTutorial && shouldLiftTutorialAutoPause(autoPausedByTutorial, input)) {
    autoPausedByTutorial = false;
    if (pace.paused) setPace({ paused: false });
  }
};
// The observation view draws every frame; the other panels read state at the publish rate.
const frameListeners = new Set<(now: number) => void>();
const onFrame = (draw: (now: number) => void) => {
  frameListeners.add(draw);
  return () => void frameListeners.delete(draw);
};
// 계정 and 기록 보관소 (M1: this browser's storage). Until a callsign is set the radio uses the placeholder 갈매기.
// NAMES is one object the sound holds too, so a new callsign reaches it in place.
const tutorialStorage: KeyValueStorage | null = (() => {
  try {
    return localStorage;
  } catch {
    return null;
  }
})();
const account = mockAccount(localStorage);
const archive = mockArchive(localStorage, (x) => validateReplay(x).ok); // the sim's 재생 자료 format check
const NAMES = { callsign: (await account.callsign()) ?? '갈매기', gridLetters: terrain.grid.letters };
const claim: typeof account.claim = async (c) => {
  const r = await account.claim(c);
  if (r.ok) NAMES.callsign = r.callsign;
  listeners.forEach((l) => l());
  return r;
};
// Once the game has ended: its 재생 자료, submitted once with the 판 기록 and 임무 요약; a new object on each change.
let result: { replay?: ReplayData; saved: DebriefSaved } | null = null;
const submitOnEnd = () => {
  if (result || game.sim.state.phase !== 'ended') return;
  if (isTutorial) {
    result = { saved: 'tutorial' };
    return;
  }
  // the current game: after a weather change its sim, init and 입력 기록 are the new ones
  const submission = submissionOf(NAMES.callsign, game.sim, game.init, game.session.log);
  const done = (saved: StoredRun | 'failed') => void (result = { replay: submission.replay, saved });
  result = { replay: submission.replay, saved: 'pending' };
  archive.submit(submission).then(done, () => done('failed'));
};
// 음성 출력 is the user's 음성 setting, not the backend variable; browsers without speech synthesis get the 무음 어댑터.
const audio = webAudio();
const sound = createSound('speechSynthesis' in window ? webSpeech : silentVoice(), audio, NAMES);
for (const gesture of ['pointerdown', 'keydown']) addEventListener(gesture, audio.unlock, { once: true });
// 음성 입력: chosen by the backend variable, off until its setting opens it. Not offered under 768 px (#178 Q8).
const heardBy = voiceInputOf(backend, location.search);
// The 작전 준비 screen's 자료 출처 lines: the land's, then the 음성 모델's where the real 음성 입력 is used.
const credited = { ...terrain, credits: [...terrain.credits, ...voiceCreditsOf(backend)] };
const talk = createTalk(heardBy, sound.hush, () => listeners.forEach((l) => l()));
const voiceSetting = createVoiceSetting(heardBy, () => {
  if (voiceSetting.setting.state !== 'on') talk.reset(); // which tells the listeners
  else listeners.forEach((l) => l());
});
const NARROW = matchMedia('(width < 768px)');
const watchNarrow = (l: () => void) => {
  NARROW.addEventListener('change', l);
  return () => NARROW.removeEventListener('change', l);
};
// 튜토리얼 각본 상태 (#235): advanced synchronously in step() before React renders, and on tab/viewport/restart changes.
let tutorialProgress: TutorialProgress = createTutorialProgress();
let tutorialUi: TutorialUiState = { narrow: NARROW.matches, tab: 'input', debriefOpen: false };
let tutorialView: TutorialView | null = null;
let tutorialResets = 0;
const syncTutorial = (notify = false) => {
  if (!isTutorial) return;
  const prevStep = tutorialProgress.step;
  const prevStatus = tutorialProgress.status;
  const nextUi: TutorialUiState = { narrow: NARROW.matches, tab: tutorialUi.tab, debriefOpen: result !== null };
  tutorialUi = nextUi;
  const advanced = advanceTutorial(tutorialProgress, game.sim.state, game.session.log, nextUi);
  tutorialProgress = advanced.progress;
  tutorialView = advanced.view;
  if (advanced.view.shouldAutoPause) {
    autoPausedByTutorial = true;
    pace = { ...pace, paused: true };
    notify = true;
  }
  if (advanced.view.completedNow) {
    markTutorialCompleted(tutorialStorage);
    notify = true;
  } else if (advanced.progress.step !== prevStep || advanced.view.status !== prevStatus) {
    notify = true;
  }
  if (notify) listeners.forEach((l) => l());
};
if (isTutorial) {
  syncTutorial(false);
  NARROW.addEventListener('change', () => syncTutorial(true));
}
// 무전 기록: a new array on every append, so its identity is a valid snapshot.
let log: readonly LogLine[] = [];
let started = false;
// test aid, read each time so a test can switch it mid-game; never an input
const timescale = () => timescaleOf(location.search, isTutorial || seedKind === 'practice');
const limit = prepLimit(Date.now, () => stretchOf(timescale()));
let prepShown: number | null = null; // the ms left in whole seconds, read at the publish rate
const step = () => {
  limit.check(game);
  const due = game.sim.state.reportDue;
  const events = game.session.step();
  submitOnEnd();
  syncTutorial();
  const s = game.sim.state;
  sound.hear(events, s);
  const lines: LogLine[] = [];
  const say = (texts: readonly (string | null)[]) => {
    for (const text of texts) if (text) lines.push({ type: 'system', tick: s.tick, text });
  };
  if (!started && s.phase === 'live') {
    started = true;
    say(['작전 개시.']);
  }
  let readBack = false;
  for (const e of events) {
    if (e.type === 'post') say(postNote(e, s.platoons, underCanopy(terrain, s.op.x, s.op.y), scenario));
    if (e.type !== 'radio') continue;
    lines.push({ ...e, at: performance.now() }); // 실전 covers a 교신 to read back after 4 s of real time
    const u = e.utterance;
    if (u.kind === 'move_notice' && u.speaker === 'observer' && s.post.move) say(moveStarted(s.post.move, scenario.frontY));
    if (u.kind === 'position_report' && u.speaker === 'fdc') {
      readBack = true;
      say([reportError(s.knownOp, s.op, s.mode)]);
    }
  }
  if (due && !s.reportDue && !readBack) say([SKIPPED]);
  if (lines.length) log = [...log, ...lines];
};
let lastPublish = 0;
startLoop(
  step,
  (now) => {
    frameListeners.forEach((draw) => draw(now));
    if (now - lastPublish < PUBLISH_MS) return;
    lastPublish = now;
    const left = limit.left(game.sim.state);
    prepShown = left === null ? null : Math.ceil(left / 1000) * 1000;
    listeners.forEach((l) => l());
  },
  () => (pace.paused ? 0 : pace.speed * timescale()),
);

const TRAINING_WARNING = '표준 모드 작전 중에 훈련 모드를 켜면 이 판은 저장만 되고 랭킹에서 제외됩니다. 계속할까요?';
/** 모드 전환 (F-14): an input. Turning training on in a standard operation asks first, the first time (demo 1407). */
function switchMode(m: Mode): void {
  const s = game.sim.state;
  if (m === s.mode || pace.paused) return;
  if (m === 'training' && s.phase === 'live' && !s.trainingUsed && !confirm(TRAINING_WARNING)) return;
  game.session.send({ a: 'mode', v: [m] });
}

let colours = terrainColours(terrain, game.init.weather);

/** A new game in 작전 준비 (a weather or gun change, or 실전 in or out): a fresh 무전 기록 and remounted panels. */
function replace(next: Game): void {
  game = next;
  games++;
  colours = terrainColours(terrain, next.init.weather);
  log = [];
  started = false;
  listeners.forEach((l) => l());
}

/** 모드 고르기 (#115 Q1): 실전 in or out in 작전 준비 makes a new game; 훈련↔표준 is the 모드 전환 input. */
function chooseMode(m: Mode): void {
  if (isTutorial) return;
  const next = remade(game, m, COMBAT);
  if (next) {
    limit.chose(m);
    replace(next);
  } else if (m !== 'combat' && game.sim.state.mode !== 'combat') switchMode(m);
}

/** 연습 시드의 기상 변경 (F-30): only in 작전 준비; a new simulation and 입력 기록, with the 관측소 후보 and the mode put in again. */
async function changeWeather(p: WeatherPreset): Promise<void> {
  if (isTutorial || seedKind !== 'practice' || game.sim.state.phase !== 'prep') return;
  const weather = await mockWeather.load(seed, seedKind, p);
  if (game.sim.state.phase !== 'prep') return; // started while the weather was on its way
  preset = p;
  replace(newGame({ ...game.init, weather }, game));
}
/** 연습의 포 고르기 (#147): like a weather change, only in a practice game's 작전 준비. */
function changeGun(id: string): void {
  if (isTutorial) return;
  const next = regunned(game, id);
  if (next) replace(next);
}

/** 인페이지 튜토리얼 다시 하기 (#226, #235): reuses the loaded terrain and resets game, pace, log, screen state, and script. */
function restartTutorial(): void {
  if (!tutorialSetup) return;
  const next = createTutorialResetState(tutorialSetup, terrain, games);
  game = next.game;
  games = next.games;
  result = next.result;
  pace = next.pace;
  autoPausedByTutorial = next.autoPaused;
  log = next.log;
  started = next.started;
  colours = terrainColours(terrain, next.game.init.weather);
  tutorialProgress = next.progress;
  tutorialUi = { narrow: NARROW.matches, tab: next.tab, debriefOpen: false };
  tutorialResets++;
  sound.hush(true);
  sound.hush(false);
  talk.reset();
  syncTutorial(true);
}

function exitTutorial(): void {
  location.assign('./');
}
const tutorialTargetWorld = () => {
  const p = game.sim.state.platoons[0];
  return p ? { x: p.x, y: p.y } : null;
};
const tutorialLastImpactWorld = () => {
  const imp = game.sim.state.missions.at(-1)?.impacts.at(-1);
  return imp ? { x: imp.x, y: imp.y } : null;
};
const showFps = new URLSearchParams(location.search).get('fps') === '1'; // 사람 검수용 fps 표시

function App() {
  const { sim, init } = useSyncExternalStore(subscribe, () => game);
  const [quality, setQuality] = useState<Quality>(DEFAULT_QUALITY); // outlives the per-game view
  const [tab, setTab] = useState<Tab>('input'); // 아래 탭 on a narrow screen
  const [pin, setPin] = useState<Pin | null>(null); // the 좌표자
  const [transfer, setTransfer] = useState<{ e: number; n: number } | null>(null); // the 좌표자 sent to the open form
  const [entryState, setEntryState] = useState<TutorialEntryState>(() => (isTutorial ? 'dismissed' : tutorialEntryState(tutorialStorage)));
  const tutorial = useSyncExternalStore(subscribe, () => tutorialView);
  const resetCount = useSyncExternalStore(subscribe, () => tutorialResets);
  const [seenReset, setSeenReset] = useState(resetCount);
  const mapViewRef = useRef<MapView>(FULL_VIEW);
  const viewShownRef = useRef<{ geom: ViewGeometry; w: number } | null>(null);
  const [offFov, setOffFov] = useState(false);
  const tick = useSyncExternalStore(subscribe, () => game.sim.state.tick);
  // The simulation replaces these objects when they change, so their identity is a valid snapshot.
  const phase = useSyncExternalStore(subscribe, () => game.sim.state.phase);
  const score = useSyncExternalStore(subscribe, () => game.sim.state.score);
  const rounds = useSyncExternalStore(subscribe, () => game.sim.record().roundsTotal);
  const op = useSyncExternalStore(subscribe, () => game.sim.state.op);
  const picked = useSyncExternalStore(subscribe, () => game.sim.state.picked);
  const reportDue = useSyncExternalStore(subscribe, () => game.sim.state.reportDue);
  const stage = useSyncExternalStore(subscribe, () => game.sim.state.radio.stage);
  const lines = useSyncExternalStore(subscribe, () => log);
  const callsign = useSyncExternalStore(subscribe, () => NAMES.callsign);
  const ended = useSyncExternalStore(subscribe, () => result);
  const voiceInput = useSyncExternalStore(subscribe, () => voiceSetting.setting);
  const narrow = useSyncExternalStore(watchNarrow, () => NARROW.matches);
  const talkLine = useSyncExternalStore(subscribe, () => talk.line);
  const [spoken, setSpoken] = useState<{ key: string; fill: Fill } | null>(null); // what was said, for the form it was said to
  const mode = useSyncExternalStore(subscribe, () => game.sim.state.mode);
  const { speed, paused } = useSyncExternalStore(subscribe, () => pace);
  const prepLeft = useSyncExternalStore(subscribe, () => prepShown);
  const covered = pauseCovers(paused, mode, phase);
  const mission = sim.state.missions.at(-1);
  const names = { callsign, gridLetters: terrain.grid.letters };
  // 탄착 편의 and the 수정값 제안: worked out once for each round landed, as the demo keeps R.suggest (786–790).
  const impact = sim.state.missions.at(-1)?.impacts.at(-1);
  const [held, setHeld] = useState<{ impact: typeof impact; help: ReturnType<typeof suggestion> } | null>(null);
  // The last lase that met something, as the demo keeps R.lastLase (1069): the simulation keeps five, misses included.
  const newestHit = sim.state.lases.find((l) => l.range);
  const [lastHit, setLastHit] = useState(newestHit);
  if (resetCount !== seenReset) {
    setSeenReset(resetCount);
    setTab('input');
    setPin(null);
    setTransfer(null);
    setHeld(null);
    setLastHit(undefined);
    setSpoken(null);
    setOffFov(false);
  }
  useEffect(() => {
    viewShownRef.current = null;
  }, [resetCount]);
  if (impact && impact !== held?.impact) setHeld({ impact, help: suggestion(deviation(sim.state)) });
  if (newestHit && newestHit !== lastHit) setLastHit(newestHit);
  const selectTab = (next: Tab) => {
    setTab(next);
    if (isTutorial) {
      tutorialUi = { ...tutorialUi, tab: next };
      syncTutorial(true);
    }
  };
  // Every form starts again whenever the demo calls renderComposer for it: a mode change, a 교신 단계 change, the post
  // setting off, arriving or set up, 위치 보고 owed or skipped, each pause toggle, and a lase hit at 표적위치. Never on a
  // tick: typing stands.
  const composerKey = [games, mode, stage, sim.state.post.state, sim.state.reportDue, paused, stage === 'loc' ? lastHit?.tick : ''].join();
  // The 표적성질 choices the forms list: made when the 입력기 is built, as it makes its own (same render, same state).
  const lists = useMemo(() => ({ desc: targetOptions(sim.state.platoons), shift: shiftOptions(sim.state.platoons) }), [composerKey]);
  // 눌러서 말하기: only while 음성 입력 is on, on a screen that offers it. Nothing to say to while 표준's pause covers the
  // forms, or once the game is over. What is said belongs to the form open at the press: the 복창 상자's asked readback
  // while one is owed, else the 입력기's.
  const voiceOn = !narrow && voiceInput.state === 'on';
  const asked = owedOf(mission?.readback ?? null)[0];
  const talkKey = asked ? `${games}-${sim.state.missions.length}-${asked}` : composerKey;
  // The form open now, for a 들린 글 that comes later: the 입력기 (and the button in it) is built again with every form.
  const openKey = useRef(talkKey);
  useEffect(() => {
    openKey.current = talkKey;
  });
  // A form closed (it was built again, the pause covers it, the game is over) or the button gone (음성 입력 off, a narrow
  // screen): what was held for it is let go, a 들린 글 still being worked out is dropped, and 기러기 is heard again. Done
  // here and not by comparing keys later: a later form can have the same key as the one that closed.
  const speakable = voiceOn && !covered && phase === 'live';
  // While it can still be spoken to (only the form changed), a 들린 글 already shown stays to be read.
  useEffect(() => talk.reset(speakable), [talkKey, speakable]);
  // What was said fills its form once: gone with that form, or with 음성 입력, it does not come back to a later one.
  if (spoken && (!voiceOn || spoken.key !== talkKey)) setSpoken(null);
  const talkBar = voiceOn && (
    <TalkBar talk={talk} line={talkLine} forms={speakable ? openForms(stage, sim.state, lists) : []} names={names} formKey={talkKey} openKey={openKey} onFill={(fill) => setSpoken({ key: talkKey, fill })} send={send} />
  );
  // The map's last point: a move takes a press, so without one the post still stands on the 관측소 후보 (demo 1416, 1427).
  // Memoized: the map redraws when its identity changes.
  const point = useMemo(() => pin ?? (picked ? { ...op, ...gridOf(terrain.grid, op) } : null), [pin, picked, op]);
  // One set of panels; app.css lays them out (wide grid, or the upright view-on-top with 아래 탭 under 768 px).
  const content = (
    <>
      {ended && (
        <Debrief
          state={sim.state}
          record={sim.record()}
          grid={terrain.grid}
          callsign={callsign}
          saved={ended.saved}
          replay={ended.replay}
          briefing={briefing}
          lines={lines}
          laserLimit={init.combat?.numbers.laserLimit}
          tutorial={
            isTutorial && tutorial
              ? {
                  status: tutorial.status === 'complete' ? 'complete' : 'incomplete',
                  onRestart: restartTutorial,
                  onExit: exitTutorial,
                }
              : undefined
          }
        />
      )}
      <div className="app" data-tab={tab}>
        <HeadBand
          tick={tick}
          score={score}
          rounds={rounds}
          mode={mode}
          speed={speed}
          paused={paused}
          phase={phase}
          prepLeft={prepLeft}
          onSpeed={(s) => setPace({ speed: s })}
          onPause={() => setPace({ paused: !paused })}
        >
          <ModeSwitch mode={mode} paused={paused} phase={phase} onMode={chooseMode} locked={isTutorial || undefined} />
          <QualityPicker quality={quality} onQuality={setQuality} />
          <SoundToggles sound={sound} voiceInput={narrow ? undefined : { setting: voiceInput, toggle: voiceSetting.toggle }} />
          <div>
            {/* M1 has only the mock backend: callsigns and records stay in this browser. */}
            <CallsignForm callsign={callsign} editable={phase === 'prep'} claim={claim} /> <output aria-live="off" aria-label="연결">오프라인</output>
          </div>
          <span>
            시드 <output aria-live="off" aria-label="시드">{seedKind === 'daily' ? '일일' : '연습'} {seed}</output>
          </span>
          <span>
            기상 <output aria-live="off" aria-label="기상">{weatherChip(init.weather)}</output>
          </span>
          <RankingDialog archive={archive} callsign={callsign} mode={mode} today={todays} scenarios={candidates} placements={PLACEMENTS} />
        </HeadBand>
        <div className="sr-only">
          <TickCounter tick={tick} />
        </div>
        <div className="view">
          <ObservationView
            key={games}
            quality={quality}
            terrain={terrain}
            colours={colours}
            weather={init.weather}
            state={sim.state}
            send={send}
            onFrame={onFrame}
            showFps={showFps}
            covered={covered}
            friends={scenario.friends}
            laserLimit={init.combat?.numbers.laserLimit}
            shownRef={isTutorial ? viewShownRef : undefined}
            tutorial={isTutorial || undefined}
          />
        </div>
        <LowerTabs tab={tab} onTab={selectTab} owed={owedOf(mission?.readback ?? null).length} tutorial={isTutorial || undefined} />
        <div data-panel="input">
          {!isTutorial && phase === 'prep' && (
            <TutorialEntry
              state={entryState}
              onStart={() => location.assign(tutorialStartHref(location.search))}
              onDismiss={() => {
                markTutorialDismissed(tutorialStorage);
                setEntryState('dismissed');
              }}
            />
          )}
          <PrepPanel
            state={{ phase, op, picked, reportDue }}
            scenario={scenario}
            briefing={briefing}
            terrain={credited}
            seed={seed}
            seedKind={seedKind}
            weather={init.weather}
            send={send}
            queued={game.session.queued}
            live={sim.state}
            preset={preset}
            onPreset={(p) => void changeWeather(p)}
            scenarios={scenarios}
            mode={mode}
            onMode={chooseMode}
            gun={init.guns.id}
            onGun={changeGun}
            tutorial={isTutorial || undefined}
          />
          <QuickRef gridLetters={terrain.grid.letters} covered={covered} />
          <ReadbackBox key={`${games}-${sim.state.missions.length}`} mission={mission} queued={game.session.queued} send={send} spoken={voiceOn && asked && spoken?.key === talkKey ? spoken.fill : null} />
          {covered ? (
            <section aria-label="입력기">
              {talkBar}
              <p role="status">일시정지 — 표준 모드에서는 정지 중에 관측 화면·지도·교신을 쓸 수 없습니다. 생각할 시간은 작전 시간 안에서 쓰십시오.</p>
            </section>
          ) : (
            <Composer key={composerKey} stage={stage} live={phase === 'live'} platoons={sim.state.platoons} names={names} grid={terrain.grid} mode={mode} send={send} state={sim.state} pin={point} lastHit={lastHit} help={held?.help} transfer={transfer} talk={talkBar} spoken={voiceOn && !asked && spoken?.key === talkKey ? spoken.fill : null} tutorial={isTutorial || undefined} />
          )}
        </div>
        <div data-panel="map" hidden={covered}>
          <MapPanel
            key={resetCount}
            terrain={terrain}
            scenario={scenario}
            state={sim.state}
            send={send}
            onFrame={onFrame}
            weather={init.weather}
            colours={colours}
            callsign={callsign}
            pin={pin}
            onPin={setPin}
            mark={point}
            onTransfer={(g) => {
              setTransfer(g);
              selectTab('input'); // the form and its 송신 are there on a phone; the demo has no tabs
            }}
            moveInMission={init.combat?.numbers.moveInMission === 1}
            viewRef={isTutorial ? mapViewRef : undefined}
            tutorial={isTutorial || undefined}
          />
        </div>
        <div data-panel="targets">
          <TargetList platoons={sim.state.platoons} mode={mode} op={op} /* re-rendered with the tick above */ />
        </div>
        <div data-panel="log">
          <RadioLog lines={lines} callsign={callsign} gridLetters={terrain.grid.letters} mode={mode} now={performance.now()} shownMs={SHOWN_MS * stretchOf(timescale())} />
        </div>
      </div>
    </>
  );
  if (isTutorial && tutorial) {
    return (
      <div className="tutorial-shell" data-ended={ended ? 'true' : undefined}>
        <TutorialBar view={tutorial} outOfView={offFov} onRestart={restartTutorial} onExit={exitTutorial} />
        <TutorialOverlay
          step={tutorial.step}
          target={tutorial.target}
          hide={tutorial.hideStrip}
          terrain={terrain}
          plannedOp={scenario.plannedOp}
          targetWorld={tutorialTargetWorld}
          lastImpactWorld={tutorialLastImpactWorld}
          mapViewRef={mapViewRef}
          viewShownRef={viewShownRef}
          onFrame={onFrame}
          onOffFov={setOffFov}
        />
        {content}
      </div>
    );
  }
  return content;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
