// PROTOTYPE, not product code, ticket #228 ("시제품: 안내 화면의 꼴").
// Floating bottom switcher (prototype skill UI.md) with live overlap & focus telemetry strip.
// Keys: [ and ] cycle variants (plain ←/→ aim the reticle in OBSERVER). Dev builds only.
import { useEffect, useSyncExternalStore } from 'react';
import { ignoreShortcut } from '@ui/shortcut';
import type { Tab } from '@ui/LowerTabs';
import * as P from './store';
import { PROTO_CSS } from './Variants';

const cycle = <T,>(xs: readonly T[], x: T, d: number) => xs[(xs.indexOf(x) + d + xs.length) % xs.length]!;

export function PrototypeSwitcher({ narrow, tab }: { narrow: boolean; tab: Tab }) {
  const s = useSyncExternalStore(P.subscribe, P.get);
  useEffect(() => {
    if (!P.PROTO) return;
    const down = (e: KeyboardEvent) => {
      if (ignoreShortcut(e)) return;
      if (e.key === '[') P.setVariant(cycle(P.VARIANTS, P.get().variant, -1));
      if (e.key === ']') P.setVariant(cycle(P.VARIANTS, P.get().variant, 1));
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, []);

  if (!import.meta.env.DEV || !P.PROTO) return null;

  const pill = {
    font: '11px ui-monospace, monospace',
    background: '#fff',
    color: '#111',
    border: 'none',
    borderRadius: 10,
    padding: '2px 7px',
    cursor: 'pointer',
  } as const;

  const telemetry = `var=${s.variant} step=${s.step} view=${narrow ? 'narrow' : 'wide'} tab=${tab} overlap=${s.overlapCount}개(${s.overlapPx}px²) focus=${s.focusedTag} | ${s.lastAction}`;

  return (
    <div
      data-prototype="switcher"
      style={{
        position: 'fixed',
        bottom: 4,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 60,
        display: 'grid',
        gap: 3,
        justifyItems: 'center',
        maxWidth: 'calc(100vw - 8px)',
      }}
    >
      <style>{PROTO_CSS}</style>
      <div
        data-prototype="debug"
        style={{
          font: '10px ui-monospace, monospace',
          background: 'rgba(0,0,0,0.88)',
          color: s.overlapCount > 0 ? '#ffd166' : '#9f9',
          padding: '2px 6px',
          borderRadius: 5,
          maxWidth: '100%',
          overflowWrap: 'anywhere',
        }}
      >
        {telemetry}
      </div>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: 4,
          alignItems: 'center',
          background: '#c2185b',
          padding: '3px 7px',
          borderRadius: 14,
          boxShadow: '0 2px 8px rgba(0,0,0,0.65)',
        }}
      >
        <button type="button" aria-label="이전 변형" style={pill} onClick={() => P.setVariant(cycle(P.VARIANTS, s.variant, -1))}>
          ←
        </button>
        <span style={{ color: '#fff', font: 'bold 11px ui-monospace, monospace' }}>
          {s.variant} ({P.VARIANT_NAME[s.variant]})
        </span>
        <button type="button" aria-label="다음 변형" style={pill} onClick={() => P.setVariant(cycle(P.VARIANTS, s.variant, 1))}>
          →
        </button>
        <button type="button" aria-label="단계 바꾸기" style={pill} onClick={() => P.setStep(cycle(P.STEPS, s.step, 1))}>
          step:{s.step}
        </button>
        {s.step === 'entry' && (
          <button type="button" aria-label="진입 상태 바꾸기" style={pill} onClick={() => P.setEntry(cycle(P.ENTRY_STATES, s.entry, 1))}>
            entry:{s.entry}
          </button>
        )}
      </div>
    </div>
  );
}
