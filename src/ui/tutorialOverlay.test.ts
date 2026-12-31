// 튜토리얼 안내 화면 (#236): pure screen-coordinate resolution for TargetRef (dom, map-point, view-point, none)
// and viewport-visibility boundary checks in Node without DOM.
import { describe, expect, test } from 'vitest';
import type { Point, TerrainData } from '@sim';
import type { TargetRef } from '@content/tutorial';
import { centreOn, FULL_VIEW, type MapView } from '@render/mapView';
import { eyeAt, focalOf, type ViewGeometry } from '@render/projection';
import { flatTerrain } from '../../tests/acceptance/terrain';
import {
  clipHighlight,
  intersectRect,
  isOutsideBounds,
  isOutsideViewport,
  resolveHighlight,
  scrollBoxOf,
  scrollDeltaFor,
  type HighlightAnchor,
  type ResolveInputs,
  type ScreenRect,
  type ViewShown,
} from './tutorialOverlay';

// flatTerrain() is 64 cells × 10 m = 640 m square at elevation 100 m.
const TERRAIN: TerrainData = flatTerrain();
const MAP_RECT: ScreenRect = { x: 100, y: 500, w: 640, h: 640 }; // 1.0 px/m at FULL_VIEW
const VIEW_RECT: ScreenRect = { x: 20, y: 60, w: 800, h: 450 }; // 16:9
const FULL_BTN: ScreenRect = { x: 240, y: 1150, w: 84, h: 30 };

function viewAt(op: Point, h: number, bino = false, w = 480): ViewShown {
  const bufH = Math.round((w * 9) / 16);
  const geom: ViewGeometry = {
    eye: eyeAt(TERRAIN, op),
    h,
    focal: focalOf(w, bino),
    cx: w / 2,
    hor: bufH / 2,
  };
  return { geom, w };
}

function makeInputs(overrides: Partial<ResolveInputs> = {}, rects: Partial<Record<HighlightAnchor, ScreenRect>> = {}): ResolveInputs {
  return {
    domRect: (key) => rects[key] ?? null,
    mapCanvasRect: MAP_RECT,
    viewCanvasRect: VIEW_RECT,
    terrain: TERRAIN,
    mapView: FULL_VIEW,
    viewShown: viewAt({ x: 320, y: 100 }, 0),
    plannedOp: { x: 320, y: 320 },
    targetWorld: { x: 320, y: 500, seen: true },
    lastImpactWorld: { x: 340, y: 500 },
    ...overrides,
  };
}

describe('튜토리얼 안내 화면: TargetRef 좌표 해석', () => {
  test('none 대상은 강조 없음으로 해석한다', () => {
    expect(resolveHighlight({ kind: 'none' }, makeInputs())).toEqual({ kind: 'none' });
  });

  test('dom 대상: 일반 컨트롤은 테두리 상자로, 좁은 화면 하단 탭은 라벨 없는 테두리만으로 해석한다', () => {
    const startRect: ScreenRect = { x: 900, y: 620, w: 220, h: 36 };
    const tabRect: ScreenRect = { x: 98, y: 310, w: 96, h: 40 };
    const inputs = makeInputs({}, { 'start-btn': startRect, 'tab-map': tabRect });

    expect(resolveHighlight({ kind: 'dom', key: 'start-btn' }, inputs)).toEqual({
      kind: 'box',
      rect: startRect,
    });

    // Rule 3: narrow inactive lower tab draws border only, no floating SVG label box over upper buttons.
    const tabResult = resolveHighlight({ kind: 'dom', key: 'tab-map' }, inputs);
    expect(tabResult).toEqual({
      kind: 'box',
      rect: tabRect,
      tabOnly: true,
    });
    expect(tabResult.kind === 'box' && tabResult.label).toBeUndefined();

    for (const key of ['tab-input', 'tab-map', 'tab-targets', 'tab-log'] as const) {
      const r = resolveHighlight({ kind: 'dom', key }, makeInputs({}, { [key]: tabRect }));
      expect(r).toEqual({ kind: 'box', rect: tabRect, tabOnly: true });
    }
  });

  test('dom 대상: 없거나 크기가 0 이하인 사각형은 none으로 해석한다 (경계 잠금)', () => {
    expect(resolveHighlight({ kind: 'dom', key: 'composer' }, makeInputs())).toEqual({ kind: 'none' });
    expect(resolveHighlight({ kind: 'dom', key: 'composer' }, makeInputs({}, { composer: { x: 10, y: 20, w: 0, h: 40 } }))).toEqual({ kind: 'none' });
    expect(resolveHighlight({ kind: 'dom', key: 'composer' }, makeInputs({}, { composer: { x: 10, y: 20, w: 40, h: 0 } }))).toEqual({ kind: 'none' });
    expect(resolveHighlight({ kind: 'dom', key: 'composer' }, makeInputs({}, { composer: { x: 10, y: 20, w: 1, h: 1 } }))).toEqual({
      kind: 'box',
      rect: { x: 10, y: 20, w: 1, h: 1 },
    });
  });

  test('map-point 대상: 전체 지도·확대 지도 좌표를 투영하고 반지름을 화면 크기에 맞게 계산한다', () => {
    // 640 m map in 640 px width -> 1.0 px/m.
    // (320, 320) is the exact centre -> local (320, 320) -> screen (100 + 320, 500 + 320) = (420, 820).
    // 10 m * 1.0 px/m = 10 px -> clamped up to minimum visible ring radius 22 px.
    const full = resolveHighlight({ kind: 'map-point', at: 'planned-op', radiusM: 10 }, makeInputs());
    expect(full).toEqual({
      kind: 'circle',
      cx: 420,
      cy: 820,
      r: 22,
      label: '계획 관측소',
    });

    // 40 m * 1.0 px/m = 40 px (between min 22 and max 56).
    const scaled = resolveHighlight({ kind: 'map-point', at: 'planned-op', radiusM: 40 }, makeInputs());
    expect(scaled.kind === 'circle' && scaled.r).toBe(40);

    // Zoomed 4x centred on target (320, 500): 4.0 px/m -> 50 m * 4.0 = 200 px -> clamped down to max 56 px.
    const zoomedView: MapView = centreOn(TERRAIN, FULL_VIEW, { x: 320, y: 500 }, 4);
    const zoomed = resolveHighlight({ kind: 'map-point', at: 'target', radiusM: 50 }, makeInputs({ mapView: zoomedView }));
    expect(zoomed.kind).toBe('circle');
    if (zoomed.kind === 'circle') {
      expect(zoomed.cx).toBeCloseTo(MAP_RECT.x + MAP_RECT.w / 2, 3);
      expect(zoomed.cy).toBeCloseTo(MAP_RECT.y + MAP_RECT.h / 2, 3);
      expect(zoomed.r).toBe(56);
      expect(zoomed.label).toBe('표적');
    }
  });

  test('map-point 경계 잠금: 지도 모서리(0, w)는 원으로, 1 m 밖은 전체 지도 폴백으로 해석한다', () => {
    // West/north/east/south exact boundaries of 640 m map: (0, 640) -> local (0, 0), (640, 0) -> local (640, 640).
    const onOrigin = resolveHighlight({ kind: 'map-point', at: 'planned-op', radiusM: 50 }, makeInputs({ plannedOp: { x: 0, y: 640 } }, { 'full-map-btn': FULL_BTN }));
    expect(onOrigin.kind).toBe('circle');

    const onFarCorner = resolveHighlight({ kind: 'map-point', at: 'planned-op', radiusM: 50 }, makeInputs({ plannedOp: { x: 640, y: 0 } }, { 'full-map-btn': FULL_BTN }));
    expect(onFarCorner.kind).toBe('circle');

    // Just outside west/east/north/south -> falls back to full-map-btn.
    for (const plannedOp of [
      { x: -1, y: 320 },
      { x: 641, y: 320 },
      { x: 320, y: 641 },
      { x: 320, y: -1 },
    ]) {
      expect(resolveHighlight({ kind: 'map-point', at: 'planned-op', radiusM: 50 }, makeInputs({ plannedOp }, { 'full-map-btn': FULL_BTN }))).toEqual({
        kind: 'box',
        rect: FULL_BTN,
        label: '전체 지도',
      });
    }
  });

  test('map-point 줌 영역 밖: full-map-btn이 있으면 단추로, 없으면 지도 캔버스로 폴백한다', () => {
    // Zoom 4x onto north-east corner (560, 560) so plannedOp (320, 320) is outside the zoomed view.
    const zoomedAway = centreOn(TERRAIN, FULL_VIEW, { x: 560, y: 560 }, 4);
    const target: TargetRef = { kind: 'map-point', at: 'planned-op', radiusM: 50 };

    expect(resolveHighlight(target, makeInputs({ mapView: zoomedAway }, { 'full-map-btn': FULL_BTN }))).toEqual({
      kind: 'box',
      rect: FULL_BTN,
      label: '전체 지도',
    });

    expect(resolveHighlight(target, makeInputs({ mapView: zoomedAway }))).toEqual({
      kind: 'box',
      rect: MAP_RECT,
      label: '전체 지도',
    });

    expect(resolveHighlight({ kind: 'map-point', at: 'target', radiusM: 50 }, makeInputs({ targetWorld: null }))).toEqual({ kind: 'none' });
    expect(resolveHighlight(target, makeInputs({ mapCanvasRect: null }))).toEqual({ kind: 'none' });
  });

  test('view-point 대상: 시야각 안의 표적과 탄착을 관측 화면 원으로 투영한다', () => {
    // Observer at (320, 100) looking due north (h=0); target at (320, 500) at same flat elevation -> exact view centre.
    const res = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs());
    expect(res.kind).toBe('circle');
    if (res.kind === 'circle') {
      expect(res.cx).toBeCloseTo(VIEW_RECT.x + VIEW_RECT.w / 2, 3);
      expect(res.cy).toBeCloseTo(VIEW_RECT.y + VIEW_RECT.h / 2, 3);
      expect(res.label).toBe('적 보병');
    }

    const impact = resolveHighlight({ kind: 'view-point', at: 'last-impact' }, makeInputs({ lastImpactWorld: { x: 320, y: 500 } }));
    expect(impact.kind).toBe('circle');
    if (impact.kind === 'circle') {
      expect(impact.cx).toBeCloseTo(VIEW_RECT.x + VIEW_RECT.w / 2, 3);
      expect(impact.label).toBe('탄착');
    }
  });

  test('view-point 대상: 시야각 밖이거나 카메라 뒤면 짧은 회전 방향의 좌/우 화살표로 해석한다', () => {
    const op = { x: 320, y: 320 };
    // Observer looking north (h=0): east target -> turn right; west target -> turn left.
    const right = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: viewAt(op, 0), targetWorld: { x: 600, y: 320, seen: true } }));
    expect(right).toMatchObject({ kind: 'arrow', dir: 'right', canvasRect: VIEW_RECT });
    if (right.kind === 'arrow') expect(right.label).toBe('표적은 오른쪽 ▶');

    const left = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: viewAt(op, 0), targetWorld: { x: 40, y: 320, seen: true } }));
    expect(left).toMatchObject({ kind: 'arrow', dir: 'left', canvasRect: VIEW_RECT });
    if (left.kind === 'arrow') expect(left.label).toBe('◀ 표적은 왼쪽');

    // Behind camera (south-east at bearing 2400 -> turn right; south-west at bearing 4000 -> turn left).
    const behindRight = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: viewAt(op, 0), targetWorld: { x: 520, y: 120, seen: true } }));
    expect(behindRight).toMatchObject({ kind: 'arrow', dir: 'right' });
    const behindLeft = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: viewAt(op, 0), targetWorld: { x: 120, y: 120, seen: true } }));
    expect(behindLeft).toMatchObject({ kind: 'arrow', dir: 'left' });

    // Wrap-around across 0/6400 mils: h=6200 looking slightly west of north, target north-east (bearing 800, +1000 mils > half-FOV 533) -> turn right.
    const wrapRight = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: viewAt(op, 6200), targetWorld: { x: 520, y: 520, seen: true } }));
    expect(wrapRight).toMatchObject({ kind: 'arrow', dir: 'right' });

    // Wrap-around the other way: h=200 looking slightly east of north, target north-west (bearing 5600, -1000 mils) -> turn left.
    const wrapLeft = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: viewAt(op, 200), targetWorld: { x: 120, y: 520, seen: true } }));
    expect(wrapLeft).toMatchObject({ kind: 'arrow', dir: 'left' });
  });

  test('view-point 탄착 화살표는 표적이 아니라 탄착의 위치를 말한다', () => {
    const impact = resolveHighlight({ kind: 'view-point', at: 'last-impact' }, makeInputs({ viewShown: viewAt({ x: 320, y: 320 }, 0), lastImpactWorld: { x: 600, y: 320 } }));
    expect(impact).toMatchObject({ kind: 'arrow', label: '탄착은 오른쪽 ▶' });
  });

  test('view-point 경계 잠금: 첫 프레임 전·빈 좌표·시야각 경계선 처리', () => {
    // Before first frame draws (viewShown === null): falls back to canvas box.
    expect(resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: null }))).toEqual({
      kind: 'box',
      rect: VIEW_RECT,
    });
    expect(resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ targetWorld: null }))).toEqual({ kind: 'none' });
    // Nobody seen (#243): no ring to press where the player looks, but still the way to turn.
    expect(resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ targetWorld: { x: 320, y: 500, seen: false } }))).toEqual({ kind: 'none' });
    expect(resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: viewAt({ x: 320, y: 320 }, 0), targetWorld: { x: 600, y: 320, seen: false } }))).toMatchObject({ kind: 'arrow', dir: 'right' });
    expect(resolveHighlight({ kind: 'view-point', at: 'last-impact' }, makeInputs({ lastImpactWorld: null }))).toEqual({ kind: 'none' });
    expect(resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewCanvasRect: null }))).toEqual({ kind: 'none' });

    // Exact horizontal FOV boundary (lock >= 0 and <= w without float drift): focal=240, cx=240, w=480 -> lat=±200 at fwd=200 gives sx=0 and sx=480 exactly.
    const op = { x: 320, y: 100 };
    const exactShown: ViewShown = {
      w: 480,
      geom: { eye: eyeAt(TERRAIN, op), h: 0, focal: 240, cx: 240, hor: 135 },
    };
    const onRightEdge = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: exactShown, targetWorld: { x: op.x + 200, y: op.y + 200, seen: true } }));
    expect(onRightEdge.kind).toBe('circle');
    const pastRightEdge = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: exactShown, targetWorld: { x: op.x + 201, y: op.y + 200, seen: true } }));
    expect(pastRightEdge).toMatchObject({ kind: 'arrow', dir: 'right' });

    const onLeftEdge = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: exactShown, targetWorld: { x: op.x - 200, y: op.y + 200, seen: true } }));
    expect(onLeftEdge.kind).toBe('circle');
    const pastLeftEdge = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: exactShown, targetWorld: { x: op.x - 201, y: op.y + 200, seen: true } }));
    expect(pastLeftEdge).toMatchObject({ kind: 'arrow', dir: 'left' });

    // Zero-width guard boundary (lock shown.w <= 0 vs < 0): w === 0 falls back to canvas box without NaN; w === 1 projects normally.
    expect(resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: { ...exactShown, w: 0 } }))).toEqual({
      kind: 'box',
      rect: VIEW_RECT,
    });
    expect(resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: { ...exactShown, w: -1 } }))).toEqual({
      kind: 'box',
      rect: VIEW_RECT,
    });
    const onePxShown: ViewShown = {
      w: 1,
      geom: { eye: eyeAt(TERRAIN, op), h: 0, focal: 1, cx: 0.5, hor: 0.5 },
    };
    expect(resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: onePxShown, targetWorld: { x: op.x, y: op.y + 200, seen: true } })).kind).toBe('circle');

    // Exact vertical FOV boundary (lock pr.sy >= 0 and pr.sy <= bufH where bufH = 270):
    // When azimuth is already in frame (lat = 0, sx = 240), pitch-only loss produces up/down arrows instead of a horizontal one.
    const straightAhead = { x: op.x, y: op.y + 200, seen: true };
    const shownAtHor = (hor: number): ViewShown => ({ w: 480, geom: { ...exactShown.geom, hor } });
    expect(resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: shownAtHor(0), targetWorld: straightAhead })).kind).toBe('circle');
    const above = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: shownAtHor(-1), targetWorld: straightAhead }));
    expect(above).toMatchObject({ kind: 'arrow', dir: 'up', label: '▲ 표적은 위' });
    if (above.kind === 'arrow') expect(above.rect.y).toBe(VIEW_RECT.y + 12);
    expect(resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: shownAtHor(270), targetWorld: straightAhead })).kind).toBe('circle');
    const below = resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: shownAtHor(271), targetWorld: straightAhead }));
    expect(below).toMatchObject({ kind: 'arrow', dir: 'down', label: '▼ 표적은 아래' });
    if (below.kind === 'arrow') expect(below.rect.y).toBe(VIEW_RECT.y + VIEW_RECT.h - 32 - 12);

    // When both azimuth and pitch are out of frame, horizontal turn still leads.
    expect(
      resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: shownAtHor(-1), targetWorld: { x: op.x + 201, y: op.y + 200, seen: true } })),
    ).toMatchObject({ kind: 'arrow', dir: 'right' });
  });

  test('뷰포트 밖 판정 경계 잠금 (상단 sticky 띠 높이 포함)', () => {
    const vp = { w: 1280, h: 900 };
    const inset = 56;
    // Exactly inside all four edges -> false.
    expect(isOutsideViewport({ x: 0, y: inset, w: 1280, h: 900 - inset }, vp, inset)).toBe(false);
    // 1 px outside each edge -> true.
    expect(isOutsideViewport({ x: 0, y: inset - 1, w: 100, h: 50 }, vp, inset)).toBe(true);
    expect(isOutsideViewport({ x: 0, y: 851, w: 100, h: 50 }, vp, inset)).toBe(true);
    expect(isOutsideViewport({ x: -1, y: 100, w: 100, h: 50 }, vp, inset)).toBe(true);
    expect(isOutsideViewport({ x: 1181, y: 100, w: 100, h: 50 }, vp, inset)).toBe(true);
  });

  test('좁은 화면 패널 경계·스크롤 델타·오버레이 클리핑 경계 잠금', () => {
    const pane: ScreenRect = { x: 0, y: 360, w: 390, h: 240 };

    // intersectRect boundaries: touching edges (0 overlap) -> null; 1 px overlap -> positive area.
    expect(intersectRect({ x: 0, y: 300, w: 390, h: 60 }, pane)).toBeNull();
    expect(intersectRect({ x: 0, y: 300, w: 390, h: 61 }, pane)).toEqual({ x: 0, y: 360, w: 390, h: 1 });

    // Form sitting above the scrollable pane (y=260..340) yet below sticky bar (56): inside window, outside pane.
    const abovePane: ScreenRect = { x: 8, y: 260, w: 374, h: 80 };
    expect(isOutsideViewport(abovePane, { w: 390, h: 600 }, 56)).toBe(false);
    expect(isOutsideBounds(abovePane, pane)).toBe(true);
    expect(scrollDeltaFor(abovePane, pane)).toEqual({ dx: 0, dy: -100 });

    // Oversized form taller than pane: aligns top edge with pane.y.
    expect(scrollDeltaFor({ x: 8, y: 320, w: 374, h: 400 }, pane)).toEqual({ dx: 0, dy: -40 });
    expect(scrollDeltaFor({ x: 8, y: 360, w: 374, h: 400 }, pane)).toEqual({ dx: 0, dy: 0 });

    // Tall map canvas on short portrait pane: scrollBoxOf focuses the ring box, producing positive dy to expose it.
    const tallCanvas: ScreenRect = { x: 6, y: 360, w: 378, h: 378 };
    const ring = { kind: 'circle' as const, cx: 195, cy: 670, r: 22, label: '계획 관측소' };
    const focus = scrollBoxOf(ring, tallCanvas, pane);
    expect(scrollDeltaFor(focus, pane).dy).toBeGreaterThan(0);

    // Zoomed-away map-point falls back to full-map-btn below the canvas: scrollBoxOf must target the button box, not the canvas.
    const fullBtnBelow: ScreenRect = { x: 140, y: 744, w: 84, h: 30 };
    const fallbackBox = { kind: 'box' as const, rect: fullBtnBelow, label: '전체 지도' };
    const fallbackFocus = scrollBoxOf(fallbackBox, tallCanvas, pane);
    expect(fallbackFocus.y + fallbackFocus.h).toBeGreaterThanOrEqual(fullBtnBelow.y + fullBtnBelow.h);
    expect(scrollDeltaFor(fallbackFocus, pane).dy).toBeGreaterThan(0);

    // Canvas that fits inside bounds: scrollBoxOf keeps the full canvas (e.g. wide-screen observation view).
    const fitsCanvas: ScreenRect = { x: 20, y: 30, w: 800, h: 450 };
    const wideBounds: ScreenRect = { x: 0, y: 56, w: 1280, h: 844 };
    expect(scrollBoxOf(ring, fitsCanvas, wideBounds)).toEqual(fitsCanvas);

    // clipHighlight: partially clipped box gets intersected rect + clip; completely hidden box/circle becomes none.
    const partial = clipHighlight({ kind: 'box', rect: { x: 8, y: 320, w: 374, h: 100 } }, pane);
    expect(partial).toEqual({ kind: 'box', rect: { x: 8, y: 360, w: 374, h: 60 }, clip: pane });
    expect(clipHighlight({ kind: 'box', rect: { x: 8, y: 200, w: 374, h: 160 } }, pane)).toEqual({ kind: 'none' });
    expect(clipHighlight({ kind: 'circle', cx: 195, cy: 338, r: 22, label: '계획 관측소' }, pane)).toEqual({ kind: 'none' });
    expect(clipHighlight({ kind: 'circle', cx: 195, cy: 339, r: 22, label: '계획 관측소' }, pane)).toEqual({
      kind: 'circle',
      cx: 195,
      cy: 339,
      r: 22,
      label: '계획 관측소',
      clip: pane,
    });
  });

  test('화살표는 관측 화면의 보이는 부분 안에 전문이 들어가고, 자리가 모자라면 그리지 않는다', () => {
    const op = { x: 320, y: 100 };
    const shownAtHor = (hor: number): ViewShown => ({ w: 480, geom: { eye: eyeAt(TERRAIN, op), h: 0, focal: 240, cx: 240, hor } });
    const arrowTo = (hor: number, dx: number) =>
      resolveHighlight({ kind: 'view-point', at: 'target' }, makeInputs({ viewShown: shownAtHor(hor), targetWorld: { x: op.x + dx, y: op.y + 200, seen: true } }));
    const raws = { up: arrowTo(-1, 0), down: arrowTo(271, 0), left: arrowTo(135, -201), right: arrowTo(135, 201) };
    const { x, y, w, h } = VIEW_RECT; // 20, 60, 800, 450
    const bounds = {
      whole: { x: 0, y: 0, w: 1280, h: 900 },
      topCovered: { x: 0, y: y + 300, w: 1280, h: 900 },
      bottomCovered: { x: 0, y: 0, w: 1280, h: y + 150 },
      tight: { x: 0, y: y + 200, w: 1280, h: 32 }, // exactly the arrow's height
      narrow: { x: x + 100, y: 0, w: 148, h: 900 }, // exactly the arrow's width
    };
    for (const [dir, raw] of Object.entries(raws)) {
      expect(raw).toMatchObject({ kind: 'arrow', dir });
      if (raw.kind !== 'arrow') continue;
      for (const [name, clip] of Object.entries(bounds)) {
        const visible = intersectRect(VIEW_RECT, clip)!;
        const shown = clipHighlight(raw, clip);
        expect(shown, `${dir} ${name}`).toMatchObject({ kind: 'arrow', dir, label: raw.label, clip: visible });
        if (shown.kind === 'arrow') expect(isOutsideBounds(shown.rect, visible), `${dir} ${name}`).toBe(false);
      }
      expect(clipHighlight(raw, bounds.whole)).toMatchObject({ rect: raw.rect });
      // One pixel short either way, or nothing of the view left: no cut-off words.
      expect(clipHighlight(raw, { ...bounds.tight, h: 31 })).toEqual({ kind: 'none' });
      expect(clipHighlight(raw, { ...bounds.narrow, w: 147 })).toEqual({ kind: 'none' });
      expect(clipHighlight(raw, { x: 0, y: y + h, w: 1280, h: 100 })).toEqual({ kind: 'none' });
    }

    // The arrow keeps to its own edge of what shows, 12 px in while there is room.
    const topCovered = clipHighlight(raws.up, bounds.topCovered);
    expect(topCovered.kind === 'arrow' && topCovered.rect).toEqual({ x: x + w / 2 - 74, y: y + 300 + 12, w: 148, h: 32 });
    const bottomCovered = clipHighlight(raws.down, bounds.bottomCovered);
    expect(bottomCovered.kind === 'arrow' && bottomCovered.rect).toEqual({ x: x + w / 2 - 74, y: y + 150 - 32 - 12, w: 148, h: 32 });
  });
});
