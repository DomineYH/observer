import type { Ref } from 'react';
import type { ScoreChange, ScoreReason } from '@sim';
import { clock } from './clock';

const REASONS: Record<ScoreReason, string> = {
  found: '탐지',
  sized: '적정 확인',
  broken: '적 무력화',
  destroyed: '적 파괴',
  early: '조기 격퇴',
  report_right: '전과 보고 일치',
  report_wrong: '전과 보고 불일치',
  danger_missed: '위험근접 미선언',
  mortar_shell: '박격포 피탄',
  apc_fire: '적 직사화기 사격',
  friendly_loss_fire: '아군 손실 (적 사격)',
  friendly_loss_mortar: '아군 손실 (박격포)',
  friendly_loss_ours: '아군 손실 (아군 포탄)',
  friendly_hit: '아군 근접 탄착',
  overrun: '진지 돌파',
  observer_lost: '관측반 전투 불능',
};
/** The reason's name, with the men lost inside its brackets. */
const nameOf = (e: ScoreChange) => (e.count ? REASONS[e.reason].replace(/\)$/, `, ${e.count}명)`) : REASONS[e.reason]);

/** 점수 내역 (#284): every change of this game's score, newest first, in a modal <dialog> (the clock keeps running). */
export function ScoreLogDialog({ ref, score, entries }: { ref: Ref<HTMLDialogElement>; score: number; entries: readonly ScoreChange[] }) {
  return (
    <dialog ref={ref} className="scorelog" aria-labelledby="scorelog-title">
      <div className="scorelog-head">
        <h2 id="scorelog-title">점수 내역</h2>
        <form method="dialog">
          <button>닫기</button>
        </form>
      </div>
      <p>합계 {score}점</p>
      {entries.length === 0 ? (
        <p>아직 점수 변동이 없습니다.</p>
      ) : (
        <ul>
          {entries
            .map((e, i) => (
              <li key={i}>
                <span>{clock(e.tick)}</span> <span>{nameOf(e)}</span> <strong data-sign={e.delta > 0 ? 'gain' : 'loss'}>{e.delta > 0 ? `+${e.delta}` : e.delta}</strong>
              </li>
            ))
            .reverse()}
        </ul>
      )}
    </dialog>
  );
}
