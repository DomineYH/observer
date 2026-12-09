// Variant B non-blocking cyan SVG highlight overlay (#228, #236): fixed full-viewport pointer-events:none layer
// with zero darkening mask, rAF/scroll/resize geometry sync, smooth scrollIntoView on step change, and border-only
// narrow lower-tab highlights.
import { useEffect, useRef, useState } from 'react';
import type { Point, TerrainData } from '@sim';
import type { StepId, TargetRef } from '@content/tutorial';
import type { MapView } from '@render/mapView';
import {
  clipHighlight,
  intersectRect,
  resolveHighlight,
  scrollBoxOf,
  scrollDeltaFor,
  type HighlightAnchor,
  type HighlightGeometry,
  type ScreenRect,
  type TargetWorld,
  type ViewShown,
} from './tutorialOverlay';

const CYAN = '#58c4dc';
const LABEL_BG = '#0f1b22';
const LABEL_TEXT = '#eaf6fa';
const NONE: HighlightGeometry = { kind: 'none' };
const CLIPS_OVERFLOW = /(auto|scroll|hidden|clip)/;
const SCROLLS_OVERFLOW = /(auto|scroll)/;
const CLIP_ID = 'tutorial-overlay-clip';

function rectOfElement(el: Element | null): ScreenRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}

function viewportBelowBar(): ScreenRect {
  const barBottom = document.querySelector('.tutorial-bar')?.getBoundingClientRect().bottom ?? 0;
  return { x: 0, y: barBottom, w: window.innerWidth, h: Math.max(0, window.innerHeight - barBottom) };
}

/** Visible bounds of `el`: viewport below the sticky strip intersected with every clipping ancestor (e.g. narrow `[data-panel]`). */
function visibleBoundsOf(el: Element | null): ScreenRect | null {
  let bounds: ScreenRect | null = viewportBelowBar();
  if (!el) return bounds;
  for (let cur = el.parentElement; cur && cur !== document.body && cur !== document.documentElement; cur = cur.parentElement) {
    const s = getComputedStyle(cur);
    if (!CLIPS_OVERFLOW.test(`${s.overflow} ${s.overflowX} ${s.overflowY}`)) continue;
    const r = rectOfElement(cur);
    if (!r) return null;
    bounds = intersectRect(bounds, r);
    if (!bounds) return null;
  }
  return bounds;
}

/** Nearest scrollable ancestor of `el`, if any (e.g. narrow `[data-panel]`). */
function scrollContainerOf(el: Element): HTMLElement | null {
  for (let cur = el.parentElement; cur && cur !== document.body && cur !== document.documentElement; cur = cur.parentElement) {
    const s = getComputedStyle(cur);
    if (!SCROLLS_OVERFLOW.test(`${s.overflow} ${s.overflowX} ${s.overflowY}`)) continue;
    if (cur.scrollHeight > cur.clientHeight || cur.scrollWidth > cur.clientWidth) return cur;
  }
  return null;
}

const queryAnchor = (key: HighlightAnchor): Element | null => document.querySelector(`[data-tutorial="${key}"]`);
const queryMapCanvas = (): Element | null => document.querySelector('canvas[aria-label="지도"]');
const queryViewCanvas = (): Element | null => document.querySelector('canvas[aria-label="관측 화면"]');

function targetElement(target: TargetRef): Element | null {
  if (target.kind === 'dom') return queryAnchor(target.key);
  if (target.kind === 'map-point') return queryMapCanvas();
  if (target.kind === 'view-point') return queryViewCanvas();
  return null;
}

const isMapFallback = (target: TargetRef, highlight: HighlightGeometry): boolean => target.kind === 'map-point' && highlight.kind === 'box';

function resolvedElement(target: TargetRef, highlight: HighlightGeometry): Element | null {
  return isMapFallback(target, highlight) ? (queryAnchor('full-map-btn') ?? queryMapCanvas()) : targetElement(target);
}

function scrollHighlightIntoView(target: TargetRef, resolved: HighlightGeometry): void {
  const el = resolvedElement(target, resolved);
  const rect = rectOfElement(el);
  if (!el || !rect) return;
  const bounds = visibleBoundsOf(el);
  if (!bounds) return;
  const focusRect = scrollBoxOf(resolved, rect, bounds);
  const { dx, dy } = scrollDeltaFor(focusRect, bounds);
  if (dx === 0 && dy === 0) return;
  const pane = scrollContainerOf(el);
  if (pane) pane.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
  else window.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
}

function LabelPill({ x, y, label }: { x: number; y: number; label: string }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x={-52} y={-11} width={104} height={20} rx={4} fill={LABEL_BG} stroke={CYAN} strokeWidth={1} />
      <text x={0} y={3} textAnchor="middle" fill={LABEL_TEXT} fontSize={11} fontFamily="ui-monospace, monospace">
        {label}
      </text>
    </g>
  );
}

/** True only when an off-FOV arrow points at the Step 3 enemy target (never Step 8 last-impact). */
export function isTargetOffFov(target: TargetRef, highlight: HighlightGeometry): boolean {
  return highlight.kind === 'arrow' && target.kind === 'view-point' && target.at === 'target';
}

export function TutorialOverlaySvg({ highlight, viewport }: { highlight: HighlightGeometry; viewport: { w: number; h: number } }) {
  if (highlight.kind === 'none') return null;
  const clip = highlight.clip;

  return (
    <svg
      data-tutorial-overlay="true"
      aria-hidden="true"
      width={viewport.w}
      height={viewport.h}
      style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: 40 }}
    >
      {clip && (
        <defs>
          <clipPath id={CLIP_ID}>
            <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} />
          </clipPath>
        </defs>
      )}
      <g clipPath={clip ? `url(#${CLIP_ID})` : undefined}>
        {highlight.kind === 'circle' && (
          <g>
            <circle
              className="tutorial-ring"
              cx={highlight.cx}
              cy={highlight.cy}
              r={highlight.r}
              fill="rgba(88,196,220,0.08)"
              stroke={CYAN}
              strokeWidth={2.5}
            />
            <circle
              cx={highlight.cx}
              cy={highlight.cy}
              r={highlight.r + 6}
              fill="none"
              stroke={CYAN}
              strokeWidth={1}
              strokeOpacity={0.45}
              strokeDasharray="4 4"
            />
            {highlight.label && (
              <LabelPill
                x={Math.min(viewport.w - 64, Math.max(64, highlight.cx))}
                y={Math.max((clip?.y ?? 0) + 14, highlight.cy - highlight.r - 16)}
                label={highlight.label}
              />
            )}
          </g>
        )}

        {highlight.kind === 'box' && (() => {
          const pad = highlight.tabOnly ? 2 : 4;
          const { rect } = highlight;
          const x1 = clip ? Math.max(clip.x, rect.x - pad) : rect.x - pad;
          const y1 = clip ? Math.max(clip.y, rect.y - pad) : rect.y - pad;
          const x2 = clip ? Math.min(clip.x + clip.w, rect.x + rect.w + pad) : rect.x + rect.w + pad;
          const y2 = clip ? Math.min(clip.y + clip.h, rect.y + rect.h + pad) : rect.y + rect.h + pad;
          return (
            <g>
              <rect
                className="tutorial-ring"
                x={x1}
                y={y1}
                width={Math.max(0, x2 - x1)}
                height={Math.max(0, y2 - y1)}
                rx={highlight.tabOnly ? 3 : 6}
                fill="rgba(88,196,220,0.06)"
                stroke={CYAN}
                strokeWidth={2.5}
              />
              {highlight.label && !highlight.tabOnly && (
                <LabelPill
                  x={Math.min(viewport.w - 64, Math.max(64, rect.x + rect.w / 2))}
                  y={Math.max((clip?.y ?? 0) + 14, y1 - 14)}
                  label={highlight.label}
                />
              )}
            </g>
          );
        })()}

        {highlight.kind === 'arrow' && (
          <g>
            <rect
              x={highlight.canvasRect.x + 2}
              y={highlight.canvasRect.y + 2}
              width={Math.max(0, highlight.canvasRect.w - 4)}
              height={Math.max(0, highlight.canvasRect.h - 4)}
              fill="none"
              stroke={CYAN}
              strokeWidth={2}
              strokeDasharray="8 6"
            />
            <g transform={`translate(${highlight.rect.x}, ${highlight.rect.y})`}>
              <rect x={0} y={0} width={highlight.rect.w} height={highlight.rect.h} rx={16} fill={LABEL_BG} stroke={CYAN} strokeWidth={2} />
              <text
                x={highlight.rect.w / 2}
                y={highlight.rect.h / 2 + 4}
                textAnchor="middle"
                fill={CYAN}
                fontSize={12}
                fontWeight="bold"
                fontFamily="ui-monospace, monospace"
              >
                {highlight.label}
              </text>
            </g>
          </g>
        )}
      </g>
    </svg>
  );
}

export interface TutorialOverlayProps {
  step: StepId;
  target: TargetRef;
  hide: boolean;
  terrain: TerrainData;
  plannedOp: Point;
  targetWorld: () => TargetWorld | null;
  lastImpactWorld: () => Point | null;
  mapViewRef: { current: MapView };
  viewShownRef: { current: ViewShown | null };
  onFrame: (draw: (now: number) => void) => () => void;
  onOffFov: (offFov: boolean) => void;
}

export function TutorialOverlay({
  step,
  target,
  hide,
  terrain,
  plannedOp,
  targetWorld,
  lastImpactWorld,
  mapViewRef,
  viewShownRef,
  onFrame,
  onOffFov,
}: TutorialOverlayProps) {
  const [highlight, setHighlight] = useState<HighlightGeometry>(NONE);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window === 'undefined' ? 1280 : window.innerWidth,
    h: typeof window === 'undefined' ? 900 : window.innerHeight,
  }));
  const lastJson = useRef('');
  const lastOffFov = useRef(false);
  const lastFallback = useRef(false);
  const liveRefs = useRef({ target, terrain, plannedOp, targetWorld, lastImpactWorld, onOffFov });
  liveRefs.current = { target, terrain, plannedOp, targetWorld, lastImpactWorld, onOffFov };

  const targetIdentity = target.kind === 'dom' ? `dom:${target.key}` : target.kind === 'map-point' ? `map:${target.at}` : target.kind === 'view-point' ? `view:${target.at}` : 'none';

  // Rule 1: on step/target change, smoothly scroll off-bounds target into its visible pane/viewport without stealing focus.
  useEffect(() => {
    if (hide || target.kind === 'none') {
      lastFallback.current = false;
      return;
    }
    const { terrain: terr, plannedOp: op, targetWorld: tw, lastImpactWorld: lw } = liveRefs.current;
    const resolved = resolveHighlight(target, {
      domRect: (key: HighlightAnchor) => rectOfElement(queryAnchor(key)),
      mapCanvasRect: rectOfElement(queryMapCanvas()),
      viewCanvasRect: rectOfElement(queryViewCanvas()),
      terrain: terr,
      mapView: mapViewRef.current,
      viewShown: viewShownRef.current,
      plannedOp: op,
      targetWorld: tw(),
      lastImpactWorld: lw(),
    });
    lastFallback.current = isMapFallback(target, resolved);
    scrollHighlightIntoView(target, resolved);
  }, [step, targetIdentity, hide, mapViewRef, viewShownRef]);

  // Live highlight geometry synced at rAF cadence + resize/scroll.
  useEffect(() => {
    if (hide || target.kind === 'none') {
      lastJson.current = '';
      lastFallback.current = false;
      setHighlight(NONE);
      if (lastOffFov.current) {
        lastOffFov.current = false;
        liveRefs.current.onOffFov(false);
      }
      return;
    }

    const compute = () => {
      const { target: t, terrain: terr, plannedOp: op, targetWorld: tw, lastImpactWorld: lw, onOffFov: notifyOffFov } = liveRefs.current;
      const raw = resolveHighlight(t, {
        domRect: (key: HighlightAnchor) => rectOfElement(queryAnchor(key)),
        mapCanvasRect: rectOfElement(queryMapCanvas()),
        viewCanvasRect: rectOfElement(queryViewCanvas()),
        terrain: terr,
        mapView: mapViewRef.current,
        viewShown: viewShownRef.current,
        plannedOp: op,
        targetWorld: tw(),
        lastImpactWorld: lw(),
      });
      const fallbackActive = isMapFallback(t, raw);
      if (fallbackActive !== lastFallback.current) {
        lastFallback.current = fallbackActive;
        scrollHighlightIntoView(t, raw);
      }
      const bounds = visibleBoundsOf(resolvedElement(t, raw));
      const next = bounds ? clipHighlight(raw, bounds) : NONE;
      const json = JSON.stringify(next);
      if (json !== lastJson.current) {
        lastJson.current = json;
        setHighlight(next);
      }
      const offFov = isTargetOffFov(t, next);
      if (offFov !== lastOffFov.current) {
        lastOffFov.current = offFov;
        notifyOffFov(offFov);
      }
    };

    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      compute();
    };

    compute();
    const stop = onFrame(compute);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', compute, true);
    return () => {
      stop();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', compute, true);
    };
  }, [hide, targetIdentity, onFrame, mapViewRef, viewShownRef]);

  if (hide) return null;
  return <TutorialOverlaySvg highlight={highlight} viewport={viewport} />;
}
