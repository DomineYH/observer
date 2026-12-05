// PROTOTYPE, not product code, ticket #228 ("시제품: 안내 화면의 꼴").
// VariantA: Anchored floating callout + SVG cutout spotlight (tests proximity vs occlusion & @floating-ui/dom gate).
// VariantB: Full-width top docked instructor strip + non-dimming outline highlight (zero overlap, 4-section stepper).
// VariantC: Input-column docked card (narrow: below tabs strip) + SVG leader connector line to target ring.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Point, Scenario, TerrainData } from '@sim';
import type { MapView } from '@render/mapView';
import type { ViewGeometry } from '@render/projection';
import type { Tab } from '@ui/LowerTabs';
import * as P from './store';

export const PROTO_CSS = `
  :root {
    --tut-accent: #58c4dc;
    --tut-accent-dim: rgba(88, 196, 220, 0.2);
    --tut-bg: #0f1b22;
    --tut-bg-soft: #12232c;
    --tut-border: #3a8ea3;
    --tut-text: #eaf6fa;
    --tut-muted: #9bc3d0;
    --tut-warn: #f0b24b;
  }
  @keyframes tutPulse {
    0%, 100% { stroke-opacity: 1; }
    50% { stroke-opacity: 0.45; }
  }
  .tut-ring {
    animation: tutPulse 1.6s ease-in-out infinite;
  }
  .tut-card-base {
    background: var(--tut-bg);
    color: var(--tut-text);
    border: 1.5px solid var(--tut-accent);
    border-radius: 6px;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.55);
    font-family: ui-monospace, Menlo, monospace;
    font-size: 13px;
    line-height: 1.45;
  }
  .tut-card-base button {
    background: var(--tut-bg-soft);
    border-color: var(--tut-border);
    color: var(--tut-text);
    font-size: 12px;
    padding: 3px 8px;
  }
  .tut-card-base button:hover {
    background: #1b3847;
  }
  .tut-card-base .tut-primary {
    background: var(--tut-accent);
    color: #07151b;
    font-weight: 700;
    border-color: var(--tut-accent);
  }
  .tut-pill {
    display: inline-block;
    background: var(--tut-accent-dim);
    border: 1px solid var(--tut-border);
    color: var(--tut-accent);
    border-radius: 999px;
    padding: 1px 7px;
    font-size: 11px;
    font-weight: 700;
  }
  .tut-pill-warn {
    background: rgba(240, 178, 75, 0.18);
    border-color: var(--tut-warn);
    color: var(--tut-warn);
  }
  .tut-hint {
    color: var(--tut-muted);
    font-size: 11.5px;
    margin: 4px 0 0;
  }
  .tut-top-strip {
    background: var(--tut-bg);
    color: var(--tut-text);
    border-bottom: 2px solid var(--tut-accent);
    padding: 6px 12px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 14px;
    font-size: 13px;
  }
  .tut-stepper {
    display: inline-flex;
    gap: 4px;
    align-items: center;
    font-size: 11px;
  }
  .tut-stepper span {
    padding: 1px 6px;
    border-radius: 3px;
    border: 1px solid #264957;
    color: var(--tut-muted);
  }
  .tut-stepper span[data-active='true'] {
    background: var(--tut-accent);
    color: #07151b;
    border-color: var(--tut-accent);
    font-weight: 700;
  }
  .tut-stepper span[data-done='true'] {
    border-color: var(--tut-border);
    color: var(--tut-accent);
  }
  .tut-entry-strip {
    background: var(--tut-bg);
    border: 1px solid var(--tut-border);
    border-radius: 5px;
    padding: 6px 8px;
    margin-bottom: 8px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 12.5px;
    color: var(--tut-text);
  }
  .tut-ref-row {
    margin: 6px 0;
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .tut-debrief-box {
    background: var(--tut-bg);
    border: 1.5px solid var(--tut-accent);
    border-radius: 6px;
    padding: 10px 12px;
    margin: 10px auto 0;
    max-width: 1500px;
    color: var(--tut-text);
  }
  @media (width < 768px) {
    .tut-top-strip {
      padding: 5px 8px;
      gap: 4px 8px;
      font-size: 12px;
    }
    .tut-top-strip + .app {
      height: calc(100dvh - 58px);
    }
    .tut-stepper {
      display: none;
    }
  }
`;

export interface ProtoContextProps {
  narrow: boolean;
  tab: Tab;
  terrain: TerrainData;
  scenario: Scenario;
  mapViewRef: { current: MapView };
  viewShownRef: { current: { geom: ViewGeometry; w: number } | null };
  targetWorld: Point;
  onFrame: (draw: (now: number) => void) => () => void;
}

/** Tracks live anchor screen geometry at rAF cadence (pan/zoom/aim/resize/scroll). */
function useLiveAnchor(spec: P.TargetSpec, ctx: ProtoContextProps): P.ResolvedAnchor {
  const [anchor, setAnchor] = useState<P.ResolvedAnchor>({ kind: 'none', rect: null });
  const lastJson = useRef('');
  useEffect(() => {
    const compute = () => {
      const next = P.resolveAnchor(spec, {
        narrow: ctx.narrow,
        tab: ctx.tab,
        terrain: ctx.terrain,
        scenario: ctx.scenario,
        mapView: ctx.mapViewRef.current,
        viewShown: ctx.viewShownRef.current,
        targetWorld: ctx.targetWorld,
      });
      const j = JSON.stringify(next);
      if (j !== lastJson.current) {
        lastJson.current = j;
        setAnchor(next);
      }
      const ae = document.activeElement;
      const focusedTag = ae && ae !== document.body ? `${ae.tagName.toLowerCase()}${ae.textContent ? `:${ae.textContent.trim().slice(0, 12)}` : ''}` : 'body';
      P.updateMetrics(P.get().overlapPx, P.get().overlapCount, focusedTag);
    };
    compute();
    const stop = ctx.onFrame(compute);
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      stop();
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [spec, ctx.narrow, ctx.tab, ctx.terrain, ctx.scenario, ctx.targetWorld, ctx.onFrame, ctx.mapViewRef, ctx.viewShownRef]);
  return anchor;
}

function SvgHighlight({
  anchor,
  dim,
  leaderFrom,
}: {
  anchor: P.ResolvedAnchor;
  dim: boolean;
  leaderFrom?: { x: number; y: number } | null;
}) {
  const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (anchor.kind === 'none' && !dim) return null;

  const pad = 6;
  const r = anchor.rect;
  const targetCenter =
    anchor.kind === 'circle' && anchor.circle
      ? { x: anchor.circle.cx, y: anchor.circle.cy }
      : r
        ? { x: r.x + r.w / 2, y: r.y + r.h / 2 }
        : null;

  return (
    <svg
      data-prototype="svg-overlay"
      aria-hidden="true"
      width={vp.w}
      height={vp.h}
      style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: 40 }}
    >
      {dim && (
        <>
          <defs>
            <mask id="tut-cutout">
              <rect x={0} y={0} width={vp.w} height={vp.h} fill="white" />
              {anchor.kind === 'circle' && anchor.circle && (
                <circle cx={anchor.circle.cx} cy={anchor.circle.cy} r={anchor.circle.r + pad} fill="black" />
              )}
              {anchor.kind === 'rect' && r && (
                <rect x={r.x - pad} y={r.y - pad} width={r.w + pad * 2} height={r.h + pad * 2} rx={6} fill="black" />
              )}
              {anchor.kind === 'offscreen-view' && anchor.canvasRect && (
                <rect x={anchor.canvasRect.x} y={anchor.canvasRect.y} width={anchor.canvasRect.w} height={anchor.canvasRect.h} rx={4} fill="black" />
              )}
            </mask>
          </defs>
          <rect x={0} y={0} width={vp.w} height={vp.h} fill="rgba(4, 10, 14, 0.48)" mask="url(#tut-cutout)" />
        </>
      )}

      {leaderFrom && targetCenter && (
        <path
          d={`M ${leaderFrom.x} ${leaderFrom.y} Q ${(leaderFrom.x + targetCenter.x) / 2} ${leaderFrom.y} ${targetCenter.x} ${targetCenter.y}`}
          fill="none"
          stroke="#58c4dc"
          strokeWidth={2}
          strokeDasharray="6 4"
          strokeOpacity={0.85}
        />
      )}

      {anchor.kind === 'circle' && anchor.circle && (
        <g>
          <circle className="tut-ring" cx={anchor.circle.cx} cy={anchor.circle.cy} r={anchor.circle.r + 4} fill="rgba(88,196,220,0.08)" stroke="#58c4dc" strokeWidth={2.5} />
          <circle cx={anchor.circle.cx} cy={anchor.circle.cy} r={anchor.circle.r + 10} fill="none" stroke="#58c4dc" strokeWidth={1} strokeOpacity={0.45} strokeDasharray="4 4" />
          {anchor.label && (
            <g transform={`translate(${anchor.circle.cx}, ${Math.max(20, anchor.circle.cy - anchor.circle.r - 16)})`}>
              <rect x={-56} y={-12} width={112} height={20} rx={4} fill="#0f1b22" stroke="#58c4dc" strokeWidth={1} />
              <text x={0} y={2} textAnchor="middle" fill="#eaf6fa" fontSize={11} fontFamily="ui-monospace, monospace">
                {anchor.label}
              </text>
            </g>
          )}
        </g>
      )}

      {anchor.kind === 'rect' && r && (
        <g>
          <rect
            className="tut-ring"
            x={r.x - pad}
            y={r.y - pad}
            width={r.w + pad * 2}
            height={r.h + pad * 2}
            rx={6}
            fill="rgba(88,196,220,0.06)"
            stroke="#58c4dc"
            strokeWidth={2.5}
          />
          {anchor.label && (
            <g transform={`translate(${Math.min(vp.w - 70, Math.max(70, r.x + r.w / 2))}, ${Math.max(18, r.y - pad - 14)})`}>
              <rect x={-64} y={-11} width={128} height={20} rx={4} fill="#0f1b22" stroke="#58c4dc" strokeWidth={1} />
              <text x={0} y={3} textAnchor="middle" fill="#eaf6fa" fontSize={11} fontFamily="ui-monospace, monospace">
                {anchor.label}
              </text>
            </g>
          )}
        </g>
      )}

      {anchor.kind === 'offscreen-view' && anchor.canvasRect && (
        <g>
          <rect
            x={anchor.canvasRect.x + 2}
            y={anchor.canvasRect.y + 2}
            width={anchor.canvasRect.w - 4}
            height={anchor.canvasRect.h - 4}
            fill="none"
            stroke="#58c4dc"
            strokeWidth={2}
            strokeDasharray="8 6"
          />
          {anchor.offscreenDir === 'left' ? (
            <g transform={`translate(${anchor.canvasRect.x + 14}, ${anchor.canvasRect.y + anchor.canvasRect.h / 2})`}>
              <rect x={0} y={-16} width={138} height={32} rx={16} fill="#0f1b22" stroke="#58c4dc" strokeWidth={2} />
              <text x={69} y={4} textAnchor="middle" fill="#58c4dc" fontSize={12} fontWeight="bold" fontFamily="ui-monospace, monospace">
                ◀ 왼쪽으로 시선 돌리기
              </text>
            </g>
          ) : (
            <g transform={`translate(${anchor.canvasRect.x + anchor.canvasRect.w - 152}, ${anchor.canvasRect.y + anchor.canvasRect.h / 2})`}>
              <rect x={0} y={-16} width={138} height={32} rx={16} fill="#0f1b22" stroke="#58c4dc" strokeWidth={2} />
              <text x={69} y={4} textAnchor="middle" fill="#58c4dc" fontSize={12} fontWeight="bold" fontFamily="ui-monospace, monospace">
                오른쪽으로 시선 돌리기 ▶
              </text>
            </g>
          )}
        </g>
      )}
    </svg>
  );
}

/** Simple pure geometric placement for Variant A (below -> above -> right -> left, clamped). */
function placeFloating(target: P.Rect | null, boxW: number, boxH: number): { left: number; top: number; placement: string } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 14;
  const margin = 10;
  if (!target) return { left: Math.max(margin, (vw - boxW) / 2), top: 64, placement: 'center-top' };
  const clampX = (x: number) => Math.max(margin, Math.min(vw - boxW - margin, x));
  const clampY = (y: number) => Math.max(margin, Math.min(vh - boxH - margin, y));
  // Try below
  if (target.y + target.h + gap + boxH <= vh - margin) {
    return { left: clampX(target.x + target.w / 2 - boxW / 2), top: target.y + target.h + gap, placement: 'bottom' };
  }
  // Try above
  if (target.y - gap - boxH >= margin) {
    return { left: clampX(target.x + target.w / 2 - boxW / 2), top: target.y - gap - boxH, placement: 'top' };
  }
  // Try left
  if (target.x - gap - boxW >= margin) {
    return { left: target.x - gap - boxW, top: clampY(target.y + target.h / 2 - boxH / 2), placement: 'left' };
  }
  // Fallback right or clamped
  return { left: clampX(target.x + target.w + gap), top: clampY(target.y), placement: 'right-clamped' };
}

/** Variant A: Anchored floating callout + translucent SVG cutout spotlight. */
export function VariantA({ step, ctx }: { step: P.StepDef; ctx: ProtoContextProps }) {
  const anchor = useLiveAnchor(step.target, ctx);
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 16, top: 64, placement: 'bottom' });

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) {
      P.updateMetrics(0, 0, P.get().focusedTag);
      return;
    }
    const r = el.getBoundingClientRect();
    if (ctx.narrow) {
      const m = P.measureOverlap({ x: r.left, y: r.top, w: r.width, h: r.height });
      P.updateMetrics(m.area, m.count, P.get().focusedTag);
      return;
    }
    const next = placeFloating(anchor.rect, r.width || 320, r.height || 130);
    setPos(next);
    const m = P.measureOverlap({ x: next.left, y: next.top, w: r.width || 320, h: r.height || 130 });
    P.updateMetrics(m.area, m.count, P.get().focusedTag);
  }, [anchor, ctx.narrow, step.id]);

  if (step.status === 'entry') return null;

  const isWarn = step.status === 'incomplete';
  const cardStyle: React.CSSProperties = ctx.narrow
    ? { position: 'fixed', left: 8, right: 8, bottom: 52, zIndex: 45, padding: '8px 10px' }
    : { position: 'fixed', left: pos.left, top: pos.top, width: 320, maxWidth: 'calc(100vw - 20px)', zIndex: 45, padding: '10px 12px' };

  return (
    <>
      <SvgHighlight anchor={anchor} dim={step.status === 'running'} />
      <aside ref={cardRef} data-prototype="callout-A" aria-label="튜토리얼 안내" className="tut-card-base" style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          <span className={`tut-pill ${isWarn ? 'tut-pill-warn' : ''}`}>
            튜토리얼 · {step.sectionLabel} ({step.stepNum}/{step.stepTotal})
          </span>
          <span style={{ display: 'inline-flex', gap: 4 }}>
            <button type="button" onClick={() => P.noteAction('다시 하기 누름')}>다시 하기</button>
            <button type="button" onClick={() => P.noteAction('튜토리얼 나가기 누름')}>나가기</button>
          </span>
        </div>
        <strong style={{ display: 'block', marginBottom: 3 }}>{step.title}</strong>
        <p style={{ margin: 0 }}>{anchor.redirectedTab ? `먼저 아래 '${anchor.label}'을 눌러 이동하세요. ${step.body}` : step.body}</p>
        <p className="tut-hint">{step.hint}</p>
      </aside>
    </>
  );
}

/** Variant B: Top full-width docked instructor strip + non-dimming crisp highlight outline. */
export function VariantBTopStrip({ step, ctx }: { step: P.StepDef; ctx: ProtoContextProps }) {
  const anchor = useLiveAnchor(step.target, ctx);
  useEffect(() => {
    // In-flow docked strip: zero overlap with game controls by construction!
    P.updateMetrics(0, 0, P.get().focusedTag);
  }, [step.id, ctx.narrow]);

  if (step.status === 'entry') return null;
  const isWarn = step.status === 'incomplete';
  const sections = [
    { n: 1, name: '1 작전 준비' },
    { n: 2, name: '2 관측' },
    { n: 3, name: '3 입력' },
    { n: 4, name: '4 결과' },
  ];

  return (
    <>
      <SvgHighlight anchor={anchor} dim={false} />
      <aside data-prototype="strip-B" aria-label="튜토리얼 안내" className="tut-top-strip">
        <span className={`tut-pill ${isWarn ? 'tut-pill-warn' : ''}`}>
          튜토리얼 {step.stepNum}/{step.stepTotal}
        </span>
        <div className="tut-stepper" aria-hidden="true">
          {sections.map((s) => (
            <span key={s.n} data-active={step.section === s.n} data-done={step.section > s.n}>
              {s.name}
            </span>
          ))}
        </div>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          <strong>{step.title}</strong>{' '}
          <span style={{ color: '#cde4ec' }}>
            {anchor.redirectedTab ? `[먼저 '${anchor.label}' 누르기] ` : ''}
            {step.body}
          </span>
        </div>
        <span style={{ display: 'inline-flex', gap: 6, marginLeft: 'auto' }}>
          <button type="button" className={isWarn ? 'tut-primary' : ''} onClick={() => P.noteAction('다시 하기 누름')}>
            다시 하기
          </button>
          <button type="button" onClick={() => P.noteAction('튜토리얼 나가기 누름')}>
            튜토리얼 나가기
          </button>
        </span>
      </aside>
    </>
  );
}

/** Variant C: Input-column docked instructor card (narrow: below-tabs strip) + SVG leader connector line. */
export function VariantCInputCard({ step, ctx }: { step: P.StepDef; ctx: ProtoContextProps }) {
  const anchor = useLiveAnchor(step.target, ctx);
  const cardRef = useRef<HTMLElement>(null);
  const [leaderFrom, setLeaderFrom] = useState<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    P.updateMetrics(0, 0, P.get().focusedTag);
    const el = cardRef.current;
    if (!el || !anchor.rect || ctx.narrow) {
      setLeaderFrom(null);
      return;
    }
    const cr = el.getBoundingClientRect();
    if (cr.width <= 0 || cr.height <= 0) {
      setLeaderFrom(null);
      return;
    }
    const targetCx = anchor.rect.x + anchor.rect.w / 2;
    const targetCy = anchor.rect.y + anchor.rect.h / 2;
    // Connect from nearest edge of docked card (left edge for view/map, bottom edge for prep/composer)
    if (targetCx < cr.left - 8) setLeaderFrom({ x: cr.left, y: Math.min(cr.bottom - 12, Math.max(cr.top + 12, targetCy)) });
    else if (targetCy > cr.bottom + 8) setLeaderFrom({ x: cr.left + cr.width / 2, y: cr.bottom });
    else setLeaderFrom(null);
  }, [anchor, ctx.narrow, step.id]);

  if (step.status === 'entry') return null;
  const isWarn = step.status === 'incomplete';

  return (
    <>
      <SvgHighlight anchor={anchor} dim={false} leaderFrom={leaderFrom} />
      <aside
        ref={cardRef}
        data-prototype="card-C"
        aria-label="튜토리얼 안내"
        className="tut-card-base"
        style={{ padding: ctx.narrow ? '6px 8px' : '9px 10px', marginBottom: 8, boxShadow: 'none' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          <span className={`tut-pill ${isWarn ? 'tut-pill-warn' : ''}`}>
            튜토리얼 · {step.sectionLabel} ({step.stepNum}/{step.stepTotal})
          </span>
          <span style={{ display: 'inline-flex', gap: 4 }}>
            <button type="button" className={isWarn ? 'tut-primary' : ''} onClick={() => P.noteAction('다시 하기 누름')}>
              다시 하기
            </button>
            <button type="button" onClick={() => P.noteAction('튜토리얼 나가기 누름')}>
              나가기
            </button>
          </span>
        </div>
        <strong style={{ display: 'block', marginBottom: 2 }}>{step.title}</strong>
        <p style={{ margin: 0 }}>{anchor.redirectedTab ? `먼저 '${anchor.label}'을 눌러 이동하세요. ${step.body}` : step.body}</p>
        <p className="tut-hint">{step.hint}</p>
      </aside>
    </>
  );
}

/** Preview of #226 3-state non-blocking entry strip above <PrepPanel> (visible when step === 'entry'). */
export function EntryStripPreview() {
  const s = useSyncExternalStore(P.subscribe, P.get);
  if (s.step !== 'entry') return null;

  if (s.entry === 'first' && !s.entryDismissed) {
    return (
      <section aria-label="튜토리얼 안내 띠" className="tut-entry-strip" data-prototype="entry-first">
        <div>
          <span className="tut-pill" style={{ marginRight: 6 }}>처음이신가요?</span>
          <span>관측소 고르기부터 임무끝까지 한 판으로 익힐 수 있습니다.</span>
        </div>
        <span style={{ display: 'inline-flex', gap: 6 }}>
          <button type="button" className="tut-primary" onClick={() => P.setStep('prep-map')}>
            튜토리얼 시작
          </button>
          <button type="button" onClick={() => P.dismissEntry()}>
            닫기
          </button>
        </span>
      </section>
    );
  }
  if (s.entry === 'done') {
    return (
      <section aria-label="튜토리얼 안내 띠" className="tut-entry-strip" data-prototype="entry-done">
        <span>
          <span className="tut-pill" style={{ marginRight: 6 }}>튜토리얼 완료</span>
          기본 절차를 마쳤습니다.
        </span>
        <button type="button" onClick={() => P.setStep('prep-map')}>
          튜토리얼 다시 하기
        </button>
      </section>
    );
  }
  return (
    <section aria-label="튜토리얼 안내 띠" className="tut-entry-strip" data-prototype="entry-returning">
      <span>기본 절차 한 판 익히기</span>
      <button type="button" onClick={() => P.setStep('prep-map')}>
        튜토리얼
      </button>
    </section>
  );
}

/** Preview of #227 Quick Reference button below <PrepPanel>. */
export function QuickRefButtonPreview() {
  const refDialog = useRef<HTMLDialogElement>(null);
  return (
    <div className="tut-ref-row" data-prototype="quick-ref-btn">
      <button type="button" onClick={() => refDialog.current?.showModal()}>
        교신 절차
      </button>
      <dialog ref={refDialog} aria-labelledby="proto-ref-title" style={{ maxWidth: 520, background: '#131911', color: '#d9ddc9', border: '1px solid #2a3525', borderRadius: 6 }}>
        <h2 id="proto-ref-title" style={{ marginTop: 0, fontSize: 16 }}>교신 절차 빠른 참조 (미리보기)</h2>
        <p style={{ fontSize: 13 }}>경고명령 → 표적위치 → 표적성질 → 사격준비 끝 → 수정 → 효력사 → 임무끝</p>
        <p style={{ fontSize: 12, color: '#8b947c' }}>숫자: 공 하나 둘 삼 넷 오 여섯 칠 팔 아홉 (실제 구현은 RADIO_GRAMMAR에서 자동 생성)</p>
        <form method="dialog">
          <button type="submit">닫기</button>
        </form>
      </dialog>
    </div>
  );
}

/** Preview of #226 tutorial Debrief completion box (when step === 'debrief'). */
export function TutorialDebriefPreview() {
  const s = useSyncExternalStore(P.subscribe, P.get);
  if (s.step !== 'debrief') return null;
  return (
    <section aria-label="사후강평" className="tut-debrief-box" data-prototype="debrief-preview">
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <div>
          <span className="tut-pill" style={{ marginRight: 8 }}>튜토리얼 완료</span>
          <strong>사후강평 — 임무 완수</strong>
        </div>
        <span style={{ display: 'inline-flex', gap: 8 }}>
          <button type="button" className="tut-primary" onClick={() => P.setStep('prep-map')}>
            다시 하기
          </button>
          <button type="button" onClick={() => P.setStep('entry')}>
            튜토리얼 나가기
          </button>
        </span>
      </div>
      <p style={{ margin: '6px 0 2px', fontSize: 13 }}>
        전과: 적 보병 1소대 파괴 · 사용 포탄 19발 · 평균 표적 오차 28 m
      </p>
      <p style={{ margin: 0, fontSize: 12, color: '#9bc3d0' }}>
        튜토리얼 판은 기록·랭킹에 저장하지 않습니다. (완료 표시만 이 브라우저에 남습니다)
      </p>
    </section>
  );
}
