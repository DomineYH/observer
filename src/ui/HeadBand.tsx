import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Mode, Phase } from '@sim';
import { QUALITIES, type Quality } from '@render/projection';
import { clock } from './clock';

export const SPEEDS = [1, 2, 4, 8] as const;
export type Speed = (typeof SPEEDS)[number];
/** 배속 단추: the next of the four, in a ring. The same in every mode. */
export const nextSpeed = (s: Speed): Speed => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length]!;
/** 표준 모드 일시정지: no free thinking time, so the view, the map and the 입력기 are hidden (demo 918). 표준 only: 훈련
 * pauses freely and 실전 cannot pause. */
export const pauseCovers = (paused: boolean, mode: Mode, phase: Phase) => paused && mode === 'standard' && phase === 'live';

/** m:ss of the ms left, rounded up: 5:00 when chosen, 0:01 in its last second. */
const prepClock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const MODE_NAMES: Record<Mode, string> = { training: '훈련', standard: '표준', combat: '실전' };
/** The three modes in the sim's order (훈련 · 표준 · 실전); the ui reads only the sim's types. */
export const MODE_ORDER = Object.keys(MODE_NAMES) as Mode[];
const QUALITY_NAMES: Record<Quality, string> = { medium: '보통', high: '높음', max: '최고' };

interface Props {
  tick: number;
  score: number;
  rounds: number;
  mode: Mode;
  speed: Speed;
  paused: boolean;
  phase: Phase;
  /** 실전's 작전 준비 시간 제한: the ms left, shown in the 경과 자리; null or absent when none applies. */
  prepLeft?: number | null;
  onSpeed: (s: Speed) => void;
  onPause: () => void;
  /** Opens the 점수 내역. */
  onScoreClick?: () => void;
  onRoundsClick?: () => void;
  /** The 머리띠 메뉴 items, in the spec's order. */
  children?: ReactNode;
}

/**
 * 머리띠, one set for every width: 경과 · 점수 · 사용 탄 · 일시정지 · 모드 딱지 · 배속 · 메뉴, then the 머리띠 메뉴. The page's CSS
 * spreads the menu inline on a wide screen and makes it a sheet over the lower tabs on a narrow one. Pause and speed
 * are not inputs, and opening the menu does not pause. 실전 has no pause (#115 Q2).
 */
export function HeadBand({ tick, score, rounds, mode, speed, paused, phase, prepLeft = null, onSpeed, onPause, onScoreClick, onRoundsClick, children }: Props) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  // Opened, the focus goes in (no trap: the game keeps running); Esc closes it and the focus goes back to 메뉴.
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('button:enabled, input:enabled, select:enabled')?.focus();
    const down = (e: KeyboardEvent) => {
      // Wherever the focus is; but the 랭킹 dialog (opened from the menu) takes its own Esc.
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [open]);
  return (
    <div className="band">
      <header>
        <span className="brand">
          OBSERVER <small>포병 관측·목업</small>
        </span>
        <span className="stat">
          {prepLeft === null ? (
            <>
              <span className="hb-label">경과 </span>
              <output aria-live="off" aria-label="경과">{clock(tick)}</output>
            </>
          ) : (
            <output aria-live="off" aria-label="준비 남은 시간">
              준비 {prepClock(prepLeft)}
            </output>
          )}
        </span>
        <span className="stat hb-score">
          <span className="hb-label">점수 </span>
          <output aria-live="off" aria-label="점수">{score}</output>
          {/* laid over the score: no width of its own, and the score stays outside the button, a status of its own */}
          <button type="button" className="hb-score-trigger" aria-label="점수 내역" aria-haspopup="dialog" onClick={onScoreClick} />
        </span>
        <span className="stat hb-rounds">
          <span className="hb-label">사용 탄 </span>
          <output aria-live="off" aria-label="사용 탄">{rounds}발</output>
          <button type="button" className="hb-rounds-trigger" aria-label="사용 탄 내역" aria-haspopup="dialog" onClick={onRoundsClick} />
        </span>
        <button type="button" aria-pressed={paused} disabled={phase !== 'live' || mode === 'combat'} onClick={onPause}>
          {paused ? '재개' : '일시정지'}
        </button>
        <output aria-live="off" aria-label="모드" className="tag">
          {MODE_NAMES[mode]}
        </output>
        <button type="button" aria-label={`배속 ×${speed}`} onClick={() => onSpeed(nextSpeed(speed))}>
          ×{speed}
        </button>
        <button ref={toggle} type="button" className="hb-toggle" aria-pressed={open} aria-controls="hb-menu" onClick={() => setOpen(!open)}>
          메뉴
        </button>
      </header>
      <section ref={menu} id="hb-menu" aria-label="머리띠 메뉴" className="hb-menu" data-open={open || undefined}>
        {children}
      </section>
    </div>
  );
}

/** 모드 전환 (F-14): an input, applied on the next tick, so not while paused or after the end. 실전 is chosen only in 작전
 * 준비 (a new game): after 작전 개시 a combat game locks all three, a training or standard game 실전 only (#115 Q1). */
export function ModeSwitch({
  mode,
  paused,
  phase,
  onMode,
  locked = false,
}: {
  mode: Mode;
  paused: boolean;
  phase: Phase;
  onMode: (m: Mode) => void;
  locked?: boolean;
}) {
  const off = locked || paused || phase === 'ended';
  return (
    <span role="group" aria-label="모드 전환">
      {MODE_ORDER.map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          disabled={off || (phase !== 'prep' && (m === 'combat' || mode === 'combat'))}
          title={phase !== 'prep' && m === 'combat' && mode !== 'combat' ? '실전은 작전 준비에서만 선택할 수 있습니다' : undefined}
          onClick={() => onMode(m)}
        >
          {MODE_NAMES[m]}
        </button>
      ))}
    </span>
  );
}

/** 화질, the player's choice: it outlives a game. */
export function QualityPicker({ quality, onQuality }: { quality: Quality; onQuality: (q: Quality) => void }) {
  return (
    <span role="group" aria-label="화질">
      {(Object.keys(QUALITIES) as Quality[]).map((q) => (
        <button key={q} type="button" aria-pressed={q === quality} onClick={() => onQuality(q)}>
          {QUALITY_NAMES[q]}
        </button>
      ))}
    </span>
  );
}
