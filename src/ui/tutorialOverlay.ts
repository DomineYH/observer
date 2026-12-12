// Pure screen-coordinate resolution for tutorial TargetRef (#236): runs in Node without DOM, reusing render/mapView
// projector and render/projection project so highlight circles track pan, zoom, and live aim identically to the canvases.
import type { Point, TerrainData } from '@sim';
import type { TargetRef, TutorialAnchor } from '@content/tutorial';
import { FULL_VIEW, projector, type MapView } from '@render/mapView';
import { eyeAt, MIL, project, type ViewGeometry } from '@render/projection';

export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type HighlightAnchor = TutorialAnchor | 'full-map-btn';

export interface ViewShown {
  geom: ViewGeometry;
  w: number;
}

export type ArrowDir = 'left' | 'right' | 'up' | 'down';

export type HighlightGeometry =
  | { kind: 'box'; rect: ScreenRect; label?: string; tabOnly?: boolean; clip?: ScreenRect }
  | { kind: 'circle'; cx: number; cy: number; r: number; label?: string; clip?: ScreenRect }
  | { kind: 'arrow'; dir: ArrowDir; canvasRect: ScreenRect; rect: ScreenRect; label: string; clip?: ScreenRect }
  | { kind: 'none' };

/** The 적 보병 ring's point, and whether it is on a seen member (else the platoon's centre, nobody seen). */
export type TargetWorld = Point & { seen: boolean };

export interface ResolveInputs {
  domRect: (key: HighlightAnchor) => ScreenRect | null;
  mapCanvasRect: ScreenRect | null;
  viewCanvasRect: ScreenRect | null;
  terrain: TerrainData;
  mapView: MapView | null;
  viewShown: ViewShown | null;
  plannedOp: Point;
  targetWorld: TargetWorld | null;
  lastImpactWorld: Point | null;
}

const MIN_MAP_RING_PX = 22;
const MAX_MAP_RING_PX = 56;
const VIEW_RING_PX = 26;
const ARROW_W = 148;
const ARROW_H = 32;
const ARROW_MARGIN = 12;

const hasArea = (r: ScreenRect | null | undefined): r is ScreenRect => r != null && r.w > 0 && r.h > 0;
const isTabAnchor = (key: TutorialAnchor): boolean => key.startsWith('tab-');

/** Intersection of two screen rectangles, or null when they do not overlap with positive area. */
export function intersectRect(a: ScreenRect, b: ScreenRect): ScreenRect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w);
  const bot = Math.min(a.y + a.h, b.y + b.h);
  return r > x && bot > y ? { x, y, w: r - x, h: bot - y } : null;
}

/** True when `rect` extends beyond `bounds` on any edge. */
export function isOutsideBounds(rect: ScreenRect, bounds: ScreenRect): boolean {
  return rect.y < bounds.y || rect.y + rect.h > bounds.y + bounds.h || rect.x < bounds.x || rect.x + rect.w > bounds.x + bounds.w;
}

/** True when `rect` extends beyond the visible viewport (below sticky strip `topInset`). */
export function isOutsideViewport(rect: ScreenRect, viewport: { w: number; h: number }, topInset = 0): boolean {
  return isOutsideBounds(rect, { x: 0, y: topInset, w: viewport.w, h: Math.max(0, viewport.h - topInset) });
}

const axisDelta = (start: number, size: number, boundStart: number, boundSize: number): number => {
  if (size > boundSize) return start - boundStart;
  if (start < boundStart) return start - boundStart;
  if (start + size > boundStart + boundSize) return start + size - (boundStart + boundSize);
  return 0;
};

/** Minimal scroll delta to expose `rect` inside `bounds`; oversized targets align their leading edge. */
export function scrollDeltaFor(rect: ScreenRect, bounds: ScreenRect): { dx: number; dy: number } {
  return {
    dx: axisDelta(rect.x, rect.w, bounds.x, bounds.w),
    dy: axisDelta(rect.y, rect.h, bounds.y, bounds.h),
  };
}

/** Rect to scroll into `bounds`: use the resolved box (e.g. `전체 지도` fallback) or oversized-canvas ring instead of the whole canvas. */
export function scrollBoxOf(highlight: HighlightGeometry, fallback: ScreenRect, bounds: ScreenRect): ScreenRect {
  if (highlight.kind === 'box') {
    if (highlight.label && !highlight.tabOnly) {
      const pad = 4;
      const topPad = 28;
      return {
        x: highlight.rect.x - pad,
        y: highlight.rect.y - topPad,
        w: highlight.rect.w + pad * 2,
        h: highlight.rect.h + topPad + pad,
      };
    }
    return highlight.rect;
  }
  if (highlight.kind === 'circle' && (fallback.h > bounds.h || fallback.w > bounds.w)) {
    const pad = 8;
    const topPad = highlight.label ? 28 : pad;
    return {
      x: highlight.cx - highlight.r - pad,
      y: highlight.cy - highlight.r - topPad,
      w: (highlight.r + pad) * 2,
      h: highlight.r * 2 + topPad + pad,
    };
  }
  return fallback;
}

/** Clips a resolved highlight to `clip` (e.g. a narrow scrollable pane); returns `none` when completely scrolled out of view. */
export function clipHighlight(highlight: HighlightGeometry, clip: ScreenRect | null): HighlightGeometry {
  if (highlight.kind === 'none' || !clip) return highlight;
  if (highlight.kind === 'box') {
    const visible = intersectRect(highlight.rect, clip);
    return visible ? { ...highlight, rect: visible, clip } : { kind: 'none' };
  }
  if (highlight.kind === 'circle') {
    const ringBox: ScreenRect = { x: highlight.cx - highlight.r, y: highlight.cy - highlight.r, w: highlight.r * 2, h: highlight.r * 2 };
    return intersectRect(ringBox, clip) ? { ...highlight, clip } : { kind: 'none' };
  }
  return intersectRect(highlight.canvasRect, clip) ? { ...highlight, clip } : { kind: 'none' };
}

/** Shortest signed azimuth turn in mils ([-3200, 3200)) from current sight heading `h` to `world` from `eye`. */
function turnDirection(eye: Point, h: number, world: Point): 'left' | 'right' {
  const bearingMil = (((Math.atan2(world.x - eye.x, world.y - eye.y) * MIL) % 6400) + 6400) % 6400;
  const delta = ((((bearingMil - h) % 6400) + 9600) % 6400) - 3200;
  return delta < 0 ? 'left' : 'right';
}

export function resolveHighlight(target: TargetRef, inputs: ResolveInputs): HighlightGeometry {
  if (target.kind === 'none') return { kind: 'none' };

  if (target.kind === 'dom') {
    const rect = inputs.domRect(target.key);
    if (!hasArea(rect)) return { kind: 'none' };
    return isTabAnchor(target.key) ? { kind: 'box', rect, tabOnly: true } : { kind: 'box', rect };
  }

  if (target.kind === 'map-point') {
    const world = target.at === 'planned-op' ? inputs.plannedOp : inputs.targetWorld;
    const canvas = inputs.mapCanvasRect;
    if (!world || !hasArea(canvas)) return { kind: 'none' };

    const p = projector(inputs.terrain, inputs.mapView ?? FULL_VIEW, canvas.w);
    const lx = p.x(world.x);
    const ly = p.y(world.y);
    if (lx < 0 || lx > canvas.w || ly < 0 || ly > canvas.h) {
      const fullBtn = inputs.domRect('full-map-btn');
      return { kind: 'box', rect: hasArea(fullBtn) ? fullBtn : canvas, label: '전체 지도' };
    }

    const cx = canvas.x + lx;
    const cy = canvas.y + ly;
    const r = Math.max(MIN_MAP_RING_PX, Math.min(MAX_MAP_RING_PX, Math.round(target.radiusM * p.k)));
    return {
      kind: 'circle',
      cx,
      cy,
      r,
      label: target.at === 'planned-op' ? '계획 관측소' : '표적',
    };
  }

  // target.kind === 'view-point'
  const world = target.at === 'target' ? inputs.targetWorld : inputs.lastImpactWorld;
  const canvas = inputs.viewCanvasRect;
  if (!world || !hasArea(canvas)) return { kind: 'none' };

  const shown = inputs.viewShown;
  if (!shown || shown.w <= 0) return { kind: 'box', rect: canvas };

  const targetEye = eyeAt(inputs.terrain, world);
  const subject = target.at === 'target' ? '표적은' : '탄착은';
  const pr = project(shown.geom, targetEye);
  const bufH = Math.round((shown.w * 9) / 16);
  if (pr && pr.sx >= 0 && pr.sx <= shown.w && pr.sy >= 0 && pr.sy <= bufH) {
    // 식별 takes only a seen member: nobody seen, nothing to ring where the player looks (#243).
    if (target.at === 'target' && !inputs.targetWorld?.seen) return { kind: 'none' };
    const cx = canvas.x + (pr.sx / shown.w) * canvas.w;
    const cy = canvas.y + (pr.sy / bufH) * canvas.h;
    return {
      kind: 'circle',
      cx,
      cy,
      r: VIEW_RING_PX,
      label: target.at === 'target' ? '적 보병' : '탄착',
    };
  }

  if (pr && pr.sx >= 0 && pr.sx <= shown.w) {
    const dir: 'up' | 'down' = pr.sy < 0 ? 'up' : 'down';
    const rect: ScreenRect =
      dir === 'up'
        ? { x: canvas.x + canvas.w / 2 - ARROW_W / 2, y: canvas.y + ARROW_MARGIN, w: ARROW_W, h: ARROW_H }
        : { x: canvas.x + canvas.w / 2 - ARROW_W / 2, y: canvas.y + canvas.h - ARROW_H - ARROW_MARGIN, w: ARROW_W, h: ARROW_H };
    return {
      kind: 'arrow',
      dir,
      canvasRect: canvas,
      rect,
      label: dir === 'up' ? `▲ ${subject} 위` : `▼ ${subject} 아래`,
    };
  }

  const dir = turnDirection(shown.geom.eye, shown.geom.h, targetEye);
  const rect: ScreenRect =
    dir === 'left'
      ? { x: canvas.x + ARROW_MARGIN, y: canvas.y + canvas.h / 2 - ARROW_H / 2, w: ARROW_W, h: ARROW_H }
      : { x: canvas.x + canvas.w - ARROW_W - ARROW_MARGIN, y: canvas.y + canvas.h / 2 - ARROW_H / 2, w: ARROW_W, h: ARROW_H };
  return {
    kind: 'arrow',
    dir,
    canvasRect: canvas,
    rect,
    label: dir === 'left' ? `◀ ${subject} 왼쪽` : `${subject} 오른쪽 ▶`,
  };
}
