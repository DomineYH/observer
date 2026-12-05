// PROTOTYPE, not product code, ticket #228 ("시제품: 안내 화면의 꼴").
// Three structurally different tutorial guidance UI variants on the existing game page behind
// ?variant=A|B|C&step=prep-map|prep-start|obs-view|input-composer|incomplete|debrief|entry&entry=first|returning|done.
// Dev builds only; inert without ?variant=.
import type { Point, Scenario, TerrainData } from '@sim';
import { FULL_VIEW, projector, type MapView } from '@render/mapView';
import { eyeAt, MIL, project, type ViewGeometry } from '@render/projection';
import type { Tab } from '@ui/LowerTabs';

export const VARIANTS = ['A', 'B', 'C'] as const;
export type Variant = (typeof VARIANTS)[number];
export const VARIANT_NAME: Record<Variant, string> = {
  A: '근접 말풍선 + SVG 스포트라이트',
  B: '상단 고정 교관 띠 + 비차단 테두리',
  C: '입력 칸 도킹 카드 + SVG 지시선',
};

export const STEPS = ['prep-map', 'prep-start', 'obs-view', 'input-composer', 'incomplete', 'debrief', 'entry'] as const;
export type ProtoStep = (typeof STEPS)[number];

export const ENTRY_STATES = ['first', 'returning', 'done'] as const;
export type EntryState = (typeof ENTRY_STATES)[number];

export type TargetSpec =
  | { kind: 'dom'; selector: string; tab?: Tab; label: string }
  | { kind: 'map-point'; at: 'planned-op'; radiusPx: number; label: string }
  | { kind: 'view-point'; at: 'target'; label: string }
  | { kind: 'none' };

export interface StepDef {
  id: ProtoStep;
  section: 1 | 2 | 3 | 4;
  sectionLabel: string;
  stepNum: number;
  stepTotal: number;
  title: string;
  body: string;
  hint: string;
  status: 'running' | 'incomplete' | 'completed' | 'entry';
  target: TargetSpec;
}

export const STEP_DEFS: Record<ProtoStep, StepDef> = {
  'prep-map': {
    id: 'prep-map',
    section: 1,
    sectionLabel: '1. 작전 준비',
    stepNum: 1,
    stepTotal: 6,
    title: '지도에서 계획 관측소를 고르세요',
    body: '지도에서 강조된 계획 관측소 위치를 눌러 관측소 후보를 정합니다. 지도를 끌거나 확대·축소해도 강조 원이 자리를 따라갑니다.',
    hint: '기다리는 조건: 지도에서 관측소 후보 선택(pick)',
    status: 'running',
    target: { kind: 'map-point', at: 'planned-op', radiusPx: 26, label: '계획 관측소' },
  },
  'prep-start': {
    id: 'prep-start',
    section: 1,
    sectionLabel: '1. 작전 준비',
    stepNum: 2,
    stepTotal: 6,
    title: '관측소를 점령하고 작전을 시작하세요',
    body: '관측소 후보를 확인했으면 아래 단추를 눌러 관측소를 점령합니다. 강조 표시는 클릭과 키보드 초점을 막지 않습니다.',
    hint: '기다리는 조건: 관측소 점령 · 작전 개시(start)',
    status: 'running',
    target: { kind: 'dom', selector: 'section[aria-label="작전 준비"] > button', tab: 'input', label: '작전 개시' },
  },
  'obs-view': {
    id: 'obs-view',
    section: 2,
    sectionLabel: '2. 관측',
    stepNum: 3,
    stepTotal: 6,
    title: '관측 화면에서 적 보병을 식별하세요',
    body: '화면을 끌거나 화살표 키로 시선을 돌려 강조된 적 부대를 확인한 뒤 눌러 식별합니다. 시야각 밖이면 가장자리 화살표로 방향을 알립니다.',
    hint: '기다리는 조건: 쌍안경·표적 식별(id) 및 레이저(lase)',
    status: 'running',
    target: { kind: 'view-point', at: 'target', label: '적 보병 1소대' },
  },
  'input-composer': {
    id: 'input-composer',
    section: 3,
    sectionLabel: '3. 입력',
    stepNum: 4,
    stepTotal: 6,
    title: '입력기에서 사격요구를 보내세요',
    body: '입력기 양식을 확인하고 송신 단추를 누릅니다. 파란 테두리의 튜토리얼 안내는 무전 기록의 교신 문구와 구분되어 보입니다.',
    hint: '기다리는 조건: 경고명령·표적위치·표적성질·수정·임무끝',
    status: 'running',
    target: { kind: 'dom', selector: 'section[aria-label="입력기"]', tab: 'input', label: '입력기' },
  },
  incomplete: {
    id: 'incomplete',
    section: 3,
    sectionLabel: '미완료',
    stepNum: 4,
    stepTotal: 6,
    title: '필수 단계를 마치기 전에 판이 끝났습니다',
    body: '아군 진지 돌파 또는 조기 종료로 현재 판을 이어갈 수 없습니다. 완료 표시는 남지 않으며, 같은 시드와 배치로 처음부터 다시 할 수 있습니다.',
    hint: '다시 하기를 누르면 1단계와 첫 화면으로 돌아갑니다.',
    status: 'incomplete',
    target: { kind: 'none' },
  },
  debrief: {
    id: 'debrief',
    section: 4,
    sectionLabel: '4. 결과 확인',
    stepNum: 6,
    stepTotal: 6,
    title: '튜토리얼 완료 — 사후강평을 확인하세요',
    body: '관측소 고르기부터 임무끝까지 한 판을 마쳤습니다. 튜토리얼 판은 기록·랭킹에 저장하지 않으며, 완료 표시만 이 브라우저에 남습니다.',
    hint: '강평 아래에서 다시 하기 또는 일반 작전으로 나가기를 고를 수 있습니다.',
    status: 'completed',
    target: { kind: 'none' },
  },
  entry: {
    id: 'entry',
    section: 1,
    sectionLabel: '일반 작전 준비 (#226/#227)',
    stepNum: 0,
    stepTotal: 6,
    title: '비모달 진입 띠 + 교신 절차 단추 확인',
    body: '일반 판 작전 준비에서 첫 방문 권유·미완료·완료 3상태 진입 띠와 교신 절차 단추가 기존 조작을 가리지 않는지 확인합니다.',
    hint: '하단 바에서 entry 상태(first / returning / done)를 바꿔 볼 수 있습니다.',
    status: 'entry',
    target: { kind: 'none' },
  },
};

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ResolvedAnchor {
  kind: 'rect' | 'circle' | 'offscreen-view' | 'none';
  rect: Rect | null;
  circle?: { cx: number; cy: number; r: number };
  offscreenDir?: 'left' | 'right';
  canvasRect?: Rect;
  label?: string;
  redirectedTab?: Tab;
  offMapFallback?: boolean;
}

const search = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const rawVariant = search.get('variant');
export const PROTO: Variant | null =
  import.meta.env.DEV && rawVariant && (VARIANTS as readonly string[]).includes(rawVariant) ? (rawVariant as Variant) : null;

const rawStep = search.get('step');
const initialStep: ProtoStep = rawStep && (STEPS as readonly string[]).includes(rawStep) ? (rawStep as ProtoStep) : 'prep-map';

const rawEntry = search.get('entry');
const initialEntry: EntryState = rawEntry && (ENTRY_STATES as readonly string[]).includes(rawEntry) ? (rawEntry as EntryState) : 'first';

interface ProtoStoreState {
  variant: Variant;
  step: ProtoStep;
  entry: EntryState;
  entryDismissed: boolean;
  lastAction: string;
  overlapPx: number;
  overlapCount: number;
  focusedTag: string;
}

let state: ProtoStoreState = {
  variant: PROTO ?? 'A',
  step: initialStep,
  entry: initialEntry,
  entryDismissed: false,
  lastAction: '초기 로드',
  overlapPx: 0,
  overlapCount: 0,
  focusedTag: 'none',
};

const listeners = new Set<() => void>();
export const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const get = () => state;
const emit = () => listeners.forEach((l) => l());

function syncUrl(patch: Partial<{ variant: Variant; step: ProtoStep; entry: EntryState }>) {
  if (typeof location === 'undefined') return;
  const p = new URLSearchParams(location.search);
  if (patch.variant) p.set('variant', patch.variant);
  if (patch.step) p.set('step', patch.step);
  if (patch.entry) p.set('entry', patch.entry);
  history.replaceState(null, '', `?${p.toString()}`);
}

export function setVariant(v: Variant) {
  state = { ...state, variant: v, lastAction: `변형 ${v} (${VARIANT_NAME[v]})` };
  syncUrl({ variant: v });
  emit();
}
export function setStep(s: ProtoStep) {
  state = { ...state, step: s, lastAction: `단계 ${s}` };
  syncUrl({ step: s });
  emit();
}
export function setEntry(e: EntryState) {
  state = { ...state, entry: e, entryDismissed: false, lastAction: `진입띠 ${e}` };
  syncUrl({ entry: e });
  emit();
}
export function dismissEntry() {
  state = { ...state, entryDismissed: true, lastAction: '진입 권유 닫기' };
  emit();
}
export function noteAction(msg: string) {
  state = { ...state, lastAction: msg };
  emit();
}
export function updateMetrics(overlapPx: number, overlapCount: number, focusedTag: string) {
  if (state.overlapPx === overlapPx && state.overlapCount === overlapCount && state.focusedTag === focusedTag) return;
  state = { ...state, overlapPx, overlapCount, focusedTag };
  emit();
}

const TAB_NAMES: Record<Tab, string> = { input: '입력', map: '지도', targets: '표적', log: '무전' };

function tabButtonRect(tab: Tab): Rect | null {
  const buttons = document.querySelectorAll('.lower-tabs button');
  for (const b of buttons) {
    if (b.textContent?.trim().startsWith(TAB_NAMES[tab])) {
      const r = b.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { x: r.left, y: r.top, w: r.width, h: r.height };
    }
  }
  return null;
}

export function resolveAnchor(
  spec: TargetSpec,
  ctx: {
    narrow: boolean;
    tab: Tab;
    terrain: TerrainData;
    scenario: Scenario;
    mapView: MapView;
    viewShown: { geom: ViewGeometry; w: number } | null;
    targetWorld: Point;
  },
): ResolvedAnchor {
  if (spec.kind === 'none') return { kind: 'none', rect: null };

  if (spec.kind === 'dom') {
    if (ctx.narrow && spec.tab && ctx.tab !== spec.tab) {
      const tr = tabButtonRect(spec.tab);
      if (tr) return { kind: 'rect', rect: tr, label: `${TAB_NAMES[spec.tab]} 탭 열기`, redirectedTab: spec.tab };
    }
    const el = document.querySelector(spec.selector);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { kind: 'rect', rect: { x: r.left, y: r.top, w: r.width, h: r.height }, label: spec.label };
    }
    return { kind: 'none', rect: null };
  }

  if (spec.kind === 'map-point') {
    if (ctx.narrow && ctx.tab !== 'map') {
      const tr = tabButtonRect('map');
      if (tr) return { kind: 'rect', rect: tr, label: '지도 탭 열기', redirectedTab: 'map' };
    }
    const canvas = document.querySelector('canvas[aria-label="지도"]');
    if (!canvas) return { kind: 'none', rect: null };
    const r = canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return { kind: 'none', rect: null };
    const p = projector(ctx.terrain, ctx.mapView ?? FULL_VIEW, r.width);
    const pt = ctx.scenario.plannedOp;
    const lx = p.x(pt.x);
    const ly = p.y(pt.y);
    const inside = lx >= 0 && lx <= r.width && ly >= 0 && ly <= r.height;
    if (!inside) {
      const fullBtn = [...document.querySelectorAll('section[aria-label="지도 패널"] button')].find((b) => b.textContent?.trim() === '전체 지도');
      const fr = fullBtn?.getBoundingClientRect();
      if (fr && fr.width > 0) return { kind: 'rect', rect: { x: fr.left, y: fr.top, w: fr.width, h: fr.height }, label: '전체 지도로 돌아가기', offMapFallback: true };
      return { kind: 'rect', rect: { x: r.left, y: r.top, w: r.width, h: r.height }, label: spec.label, offMapFallback: true };
    }
    const cx = r.left + lx;
    const cy = r.top + ly;
    const rad = spec.radiusPx;
    return {
      kind: 'circle',
      circle: { cx, cy, r: rad },
      rect: { x: cx - rad, y: cy - rad, w: rad * 2, h: rad * 2 },
      label: spec.label,
    };
  }

  if (spec.kind === 'view-point') {
    const canvas = document.querySelector('canvas[aria-label="관측 화면"]');
    if (!canvas) return { kind: 'none', rect: null };
    const r = canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return { kind: 'none', rect: null };
    const canvasRect: Rect = { x: r.left, y: r.top, w: r.width, h: r.height };
    const shown = ctx.viewShown;
    if (!shown) return { kind: 'rect', rect: canvasRect, label: spec.label };
    const targetEye = eyeAt(ctx.terrain, ctx.targetWorld);
    const pr = project(shown.geom, targetEye);
    const bufH = Math.round((shown.w * 9) / 16);
    const scaleX = r.width / shown.w;
    const scaleY = r.height / bufH;
    if (pr && pr.sx >= 0 && pr.sx <= shown.w && pr.sy >= 0 && pr.sy <= bufH) {
      const cx = r.left + pr.sx * scaleX;
      const cy = r.top + pr.sy * scaleY;
      const rad = 28;
      return {
        kind: 'circle',
        circle: { cx, cy, r: rad },
        rect: { x: cx - rad, y: cy - rad, w: rad * 2, h: rad * 2 },
        canvasRect,
        label: spec.label,
      };
    }
    const dx = targetEye.x - shown.geom.eye.x;
    const dy = targetEye.y - shown.geom.eye.y;
    const bearingMil = ((Math.atan2(dx, dy) * MIL) % 6400 + 6400) % 6400;
    const delta = ((bearingMil - shown.geom.h + 9600) % 6400) - 3200;
    const dir: 'left' | 'right' = delta < 0 ? 'left' : 'right';
    const edgeRect: Rect =
      dir === 'left'
        ? { x: r.left + 12, y: r.top + r.height / 2 - 20, w: 120, h: 40 }
        : { x: r.right - 132, y: r.top + r.height / 2 - 20, w: 120, h: 40 };
    return { kind: 'offscreen-view', rect: edgeRect, offscreenDir: dir, canvasRect, label: spec.label };
  }

  return { kind: 'none', rect: null };
}

/** Measures overlap area (px²) between a floating callout box and critical interactive controls. */
export function measureOverlap(box: Rect | null): { area: number; count: number } {
  if (!box) return { area: 0, count: 0 };
  const selectors = [
    'canvas[aria-label="관측 화면"]',
    'canvas[aria-label="지도"]',
    '.lower-tabs',
    'section[aria-label="작전 준비"] button',
    'section[aria-label="입력기"] button',
    'section[aria-label="입력기"] input',
    'section[aria-label="입력기"] select',
    'section[aria-label="관측"] button',
  ];
  let area = 0;
  let count = 0;
  const seen = new Set<Element>();
  for (const sel of selectors) {
    for (const el of document.querySelectorAll(sel)) {
      if (seen.has(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const ix = Math.max(0, Math.min(box.x + box.w, r.right) - Math.max(box.x, r.left));
      const iy = Math.max(0, Math.min(box.y + box.h, r.bottom) - Math.max(box.y, r.top));
      if (ix > 0 && iy > 0) {
        area += Math.round(ix * iy);
        count++;
      }
    }
  }
  return { area, count };
}
