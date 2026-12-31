import type { Ref } from 'react';
import type { ReadonlySimState } from '@sim';
import { targetLabel } from './debrief';
import type { LogLine } from './RadioLog';

export function RoundsRule({ gunCount }: { gunCount: number }) {
  return (
    <p>
      포대 {gunCount}문 합산 · 조정은 한 번에 1발, 효력사 1회는 {gunCount}문 × 문당 확정 발수입니다.
      요청 발수와 다르면 사격지휘통보에서 확정한 발수를 씁니다.
      <br />
      예) 조정 1발 + {gunCount}문 × 3발 × 5회 = {1 + gunCount * 3 * 5}발
    </p>
  );
}

interface Props {
  ref: Ref<HTMLDialogElement>;
  rounds: number;
  missions: ReadonlySimState['missions'];
  lines: readonly LogLine[];
  gunCount: number;
}

type Firing = { initial: number; adjust: number; volleys: Map<number, number> };

// 재효력사 overwrites m.mto.rounds. Keep each confirmation until the actual shot; only 효력사 names a fuze at 준비 끝.
function breakdown(missions: Props['missions'], lines: Props['lines'], gunCount: number) {
  const byTarget = new Map<number, Firing>();
  let current: Firing | undefined;
  let confirmed = 0;
  let ffe = false;
  for (const l of lines) {
    if (l.type !== 'radio' || l.utterance.speaker !== 'fdc') continue;
    const u = l.utterance;
    if (u.kind === 'mto') {
      confirmed = u.slots.rounds;
      current = { initial: confirmed, adjust: 0, volleys: new Map() };
      byTarget.set(u.slots.targetNumber, current);
    } else if (u.kind === 'repeat_ack') confirmed = u.slots.rounds;
    else if (u.kind === 'ready') ffe = u.slots.fuze !== undefined;
    else if (u.kind === 'shot' && current) {
      if (ffe) current.volleys.set(confirmed, (current.volleys.get(confirmed) ?? 0) + 1);
      else current.adjust++;
    }
  }

  return missions.filter((m) => m.impacts.length + m.flights.length > 0).map((m) => {
    const total = m.impacts.length + m.flights.length;
    if (m.readback?.mto) return `사격지휘통보 복창 대기 중 · ${total}발`;
    const firing = m.mto && byTarget.get(m.mto.targetNumber);
    const title = `${targetLabel(m)} · ${total}발`;
    if (!firing) return title;
    const parts = firing.adjust ? [`조정 ${firing.adjust}발`] : [];
    for (const [rounds, count] of firing.volleys) parts.push(`효력사 ${gunCount}문 × ${rounds}발 × ${count}회`);
    const request = m.description && m.description.rounds !== firing.initial ? ` · 최초 요청 ${m.description.rounds}발 → 확정 ${firing.initial}발` : '';
    return `${title} · ${parts.join(' + ')}${request}`;
  });
}

export function RoundsLogDialog({ ref, rounds, missions, lines, gunCount }: Props) {
  const rows = breakdown(missions, lines, gunCount);
  return (
    <dialog ref={ref} className="roundslog" aria-labelledby="roundslog-title">
      <div className="scorelog-head">
        <h2 id="roundslog-title">사용 탄 내역</h2>
        <form method="dialog">
          <button>닫기</button>
        </form>
      </div>
      <p>합계 {rounds}발</p>
      <RoundsRule gunCount={gunCount} />
      {rows.length ? <ul>{rows.map((row, i) => <li key={i}>{row}</li>)}</ul> : <p>아직 발사한 탄이 없습니다.</p>}
    </dialog>
  );
}
