// 관측소 위치 보고 (demo lines 941–946, 1015): after the move and the setup, the post's grid — prefilled in 훈련, in 표준
// from the map's last point — with its preview and 송신, or going on without reporting it.
import { useState } from 'react';
import type { GridRef, Input, Mode, Point } from '@sim';
import { gridOf } from '@render/mapView';
import { Preview } from './CorrectionForm';
import { POSITION_HINT } from './post';
import { posDraft, POS_SKIP } from './radio/drafts';
import type { Fill } from './radio/matching';
import type { RadioNames } from './radio/sentence';
import { useSpokenSend } from './talk';

const four = (n: number) => String(n).padStart(4, '0');

interface Props {
  op: Point; // where the post stands: 훈련 fills in its grid
  grid: GridRef;
  names: RadioNames;
  mode: Mode;
  send: (input: Input) => void;
  /** The map's last point: 표준 starts from it (demo 942). */
  pin?: { e: number; n: number } | null;
  /** 위치 보고에 입력: a new object each press fills the fields. */
  transfer?: { e: number; n: number } | null;
  /** What was just said: a new 위치 보고 fill replaces the fields. */
  spoken?: Fill | null;
  /** 튜토리얼 강조 앵커 부착 여부 (#236). */
  tutorial?: boolean;
}

export function PositionForm({ op, grid, names, mode, send, pin, transfer, spoken = null, tutorial }: Props) {
  const [at, setAt] = useState(() => {
    const g = mode === 'training' ? gridOf(grid, op) : pin;
    return g ? { e: four(g.e), n: four(g.n) } : { e: '', n: '' };
  });
  const [lastTransfer, setLastTransfer] = useState(transfer);
  if (transfer !== lastTransfer) {
    setLastTransfer(transfer);
    if (transfer) setAt({ e: four(transfer.e), n: four(transfer.n) });
  }
  const [lastSpoken, setLastSpoken] = useState<Fill | null>(null);
  if (spoken !== lastSpoken) {
    setLastSpoken(spoken);
    if (spoken?.form === 'pos') setAt({ e: spoken.e, n: spoken.n });
  }
  const draft = posDraft(at.e, at.n);
  const sendRef = useSpokenSend(spoken?.form === 'pos' ? spoken : null, () => draft && send(draft.input));
  return (
    <section aria-label="위치 보고" data-tutorial={tutorial ? 'pos-report' : undefined}>
      <p>관측소 위치 보고</p>
      현 위치 {grid.letters}{' '}
      {(['e', 'n'] as const).map((k) => (
        <label key={k}>
          {k === 'e' ? '동' : '북'}{' '}
          <input inputMode="numeric" maxLength={4} size={4} value={at[k]} onChange={(ev) => setAt({ ...at, [k]: ev.target.value })} />
        </label>
      ))}
      <Preview draft={draft} empty="동·북 네 자리씩" names={names} mode={mode} send={send} sendRef={sendRef} />
      <button type="button" onClick={() => send(POS_SKIP)}>
        보고하지 않고 계속
      </button>
      <p>{POSITION_HINT[mode]}</p>
    </section>
  );
}
